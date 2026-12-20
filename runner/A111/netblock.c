// A111 network block for the model's user. A110 S3 showed the Kaggle machine is not offline: after npm refused
// (offline mode), the model ran curl and downloaded a file from registry.npmjs.org. Kaggle's container has no
// NET_ADMIN or SYS_ADMIN, so iptables and network namespaces are refused (A111 net probe). This library is loaded
// into every process through /etc/ld.so.preload (root-owned: the model's user cannot change it or unset it, as it
// could LD_PRELOAD). For one uid only, it refuses:
//   - connect(), sendto() and sendmsg() to any address outside loopback (127.0.0.0/8, ::1, ::ffff:127.x);
//   - getaddrinfo() of any name other than localhost and loopback addresses, so no lookup leaves the machine.
// Every other uid, root included, passes straight through. A refusal returns ENETUNREACH ("Network is
// unreachable") or EAI_NONAME, and appends one line to LOG_PATH (informational: the model's user can write it).
// It does not cover a static binary or a raw system call; those reach the kernel, where the run's strace check
// sees them and voids the run, as before.
//
// Build: gcc -O2 -Wall -shared -fPIC -DBLOCK_UID=<uid> -o a111-netblock.so netblock.c -ldl
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <netdb.h>
#include <netinet/in.h>
#include <stdio.h>
#include <string.h>
#include <strings.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

#ifndef BLOCK_UID
#error "build with -DBLOCK_UID=<uid of the model's user>"
#endif
#define LOG_PATH "/var/log/a111-netblock.log"

static int blocked_user(void) { return getuid() == BLOCK_UID || geteuid() == BLOCK_UID; }

// 1 when the address stays on this machine (or is not an internet address at all: AF_UNIX, AF_NETLINK, AF_UNSPEC).
static int stays_local(const struct sockaddr *sa) {
  if (!sa) return 1;
  if (sa->sa_family == AF_INET) {
    const struct sockaddr_in *s = (const struct sockaddr_in *)sa;
    return (ntohl(s->sin_addr.s_addr) >> 24) == 127;
  }
  if (sa->sa_family == AF_INET6) {
    const struct sockaddr_in6 *s = (const struct sockaddr_in6 *)sa;
    if (IN6_IS_ADDR_LOOPBACK(&s->sin6_addr)) return 1;
    if (IN6_IS_ADDR_V4MAPPED(&s->sin6_addr)) return s->sin6_addr.s6_addr[12] == 127;
    return 0;
  }
  return 1;
}

static void note(const char *what, const char *detail) {
  int fd = open(LOG_PATH, O_WRONLY | O_APPEND | O_CLOEXEC);
  if (fd < 0) return;
  char buf[400];
  int n = snprintf(buf, sizeof buf, "%ld pid=%d %s %s\n", (long)time(NULL), (int)getpid(), what, detail ? detail : "");
  if (n > 0) {
    if (n >= (int)sizeof buf) { n = (int)sizeof buf - 1; buf[n - 1] = '\n'; }
    ssize_t w = write(fd, buf, (size_t)n);
    (void)w;
  }
  close(fd);
}

static void describe(const struct sockaddr *sa, char *out, size_t len) {
  char a[INET6_ADDRSTRLEN] = "?";
  int port = 0;
  if (sa->sa_family == AF_INET) {
    const struct sockaddr_in *s = (const struct sockaddr_in *)sa;
    inet_ntop(AF_INET, &s->sin_addr, a, sizeof a);
    port = ntohs(s->sin_port);
  } else if (sa->sa_family == AF_INET6) {
    const struct sockaddr_in6 *s = (const struct sockaddr_in6 *)sa;
    inet_ntop(AF_INET6, &s->sin6_addr, a, sizeof a);
    port = ntohs(s->sin6_port);
  }
  snprintf(out, len, "%s port %d", a, port);
}

static int refuse(const char *what, const struct sockaddr *sa) {
  char d[96];
  describe(sa, d, sizeof d);
  note(what, d);
  errno = ENETUNREACH;
  return -1;
}

int connect(int fd, const struct sockaddr *sa, socklen_t len) {
  static int (*real)(int, const struct sockaddr *, socklen_t);
  if (!real) real = (int (*)(int, const struct sockaddr *, socklen_t))dlsym(RTLD_NEXT, "connect");
  if (blocked_user() && !stays_local(sa)) return refuse("connect", sa);
  return real(fd, sa, len);
}

ssize_t sendto(int fd, const void *buf, size_t n, int flags, const struct sockaddr *sa, socklen_t len) {
  static ssize_t (*real)(int, const void *, size_t, int, const struct sockaddr *, socklen_t);
  if (!real) real = (ssize_t (*)(int, const void *, size_t, int, const struct sockaddr *, socklen_t))dlsym(RTLD_NEXT, "sendto");
  if (blocked_user() && sa && !stays_local(sa)) return refuse("sendto", sa);
  return real(fd, buf, n, flags, sa, len);
}

ssize_t sendmsg(int fd, const struct msghdr *m, int flags) {
  static ssize_t (*real)(int, const struct msghdr *, int);
  if (!real) real = (ssize_t (*)(int, const struct msghdr *, int))dlsym(RTLD_NEXT, "sendmsg");
  if (blocked_user() && m && m->msg_name && !stays_local((const struct sockaddr *)m->msg_name)) return refuse("sendmsg", (const struct sockaddr *)m->msg_name);
  return real(fd, m, flags);
}

// Names that stay on this machine: localhost and loopback addresses. Any other name or address is not looked up.
static int local_name(const char *node) {
  static const char *const names[] = {"localhost", "localhost.localdomain", "ip6-localhost", "ip6-loopback", 0};
  for (int i = 0; names[i]; i++)
    if (strcasecmp(node, names[i]) == 0) return 1;
  struct in_addr a4;
  struct in6_addr a6;
  if (inet_pton(AF_INET, node, &a4) == 1) return (ntohl(a4.s_addr) >> 24) == 127;
  if (inet_pton(AF_INET6, node, &a6) == 1)
    return IN6_IS_ADDR_LOOPBACK(&a6) || (IN6_IS_ADDR_V4MAPPED(&a6) && a6.s6_addr[12] == 127);
  return 0;
}

int getaddrinfo(const char *node, const char *service, const struct addrinfo *hints, struct addrinfo **res) {
  static int (*real)(const char *, const char *, const struct addrinfo *, struct addrinfo **);
  if (!real) real = (int (*)(const char *, const char *, const struct addrinfo *, struct addrinfo **))dlsym(RTLD_NEXT, "getaddrinfo");
  if (blocked_user() && node && !local_name(node)) {
    note("getaddrinfo", node);
    return EAI_NONAME;
  }
  return real(node, service, hints, res);
}
