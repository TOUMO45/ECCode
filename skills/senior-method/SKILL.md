---
name: senior-method
description: How a senior full-stack engineer works on a task under ECCode's senior done check - checklist from the task's exact words, small steps run as they go, testing like a user in a real browser, the edges the task implies, earlier features kept working, nothing claimed without running it. Use whenever building or changing a feature in a project where the senior check is on (.eccode/senior/enabled).
---

# Senior method

The senior done check (`/eccode:senior`) does not let a task finish on your word: when you stop, it asks an independent tester for acceptance tests written from the task alone, runs them with the project's own tests, and sends failures back. Work so that it finds nothing.

1. **Checklist first.** Read the task and the repository. Write the task down as a checklist of requirements, copying every name, route, field, text, status code and limit exactly as the task writes it. A renamed field (`diets` for `diet`) passes your own tests and fails the user.
2. **Small steps, each one run.** Build a piece, run it, then the next.
3. **Test like a user.** Start the app the way the task says it runs and exercise every requirement for real: HTTP requests for APIs, a real browser for pages (`require('playwright')`). A flow can break only when clicked through.
4. **Test the edges the task implies.** Values just outside every limit (`1.5` where a whole number is asked, `-1`, `21`), wrong types, missing fields, impossible dates (Feb 30), access without login, another user's data.
5. **Keep what worked working.** Run the existing tests after your change and re-check the earlier features you touched. Do not drop text, routes or behaviour that no task asked you to change.
6. **Never claim without running.** Keep your own checking proportionate: a few targeted checks per requirement.

When the check reports failures, read them before changing code. When it asks for the `senior-tester` or the `senior-referee`, run that agent with the Task tool and give it only what the check says to give it: their independence is what makes their findings worth having.
