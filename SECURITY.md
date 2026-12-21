# Security

Aakar runs on your own computer and keeps your boards there. The things worth protecting are those boards and their
reviews, and the main risks are script injection, malicious imported files, prompt injection through text on a
board, a compromised dependency, and mistakes in the `aakar` command's local server route. The controls are listed in
[docs/DECISIONS.md](docs/DECISIONS.md) and tested; [PRIVACY.md](PRIVACY.md) lists every network destination.

## Reporting a problem

Please report a security problem **privately**, through GitHub's private security advisories: open the repository's
**Security** tab, choose **Report a vulnerability**, and describe what you found. Please do not open a public issue
or pull request for it.

Say what you did, what you expected, what happened and which version and browser you used. A file that shows the
problem helps. You will get an answer as soon as it can be read; nothing is promised on speed, since this is
maintained by one person in their own time. If the problem is real it is fixed in a new release, and the advisory
is published with credit to you if you wish.

## What is in scope

- The app: anything that lets a file, a pasted reply or a model's answer run code, reach another origin or read data it
  should not.
- The `aakar` command: any path, method, host or origin it should have refused, and any way for a web page elsewhere
  to reach your Ollama through it.
- The build: a dependency or script that runs at install time.

What is not: a problem that needs an attacker to already have control of your computer or browser profile, or a model
that gives poor advice (those are ordinary issues).

## Supported versions

Only the newest release is supported.
