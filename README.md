# GAF Console

A desktop app for creating, governing, and monitoring automations built with the Gitarius Automation Framework (GAF).

**Status:** early development, version 0.1.0. The app shows, runs, and governs tasks in a GAF workspace. Developers can also create, build, and validate tasks with Claude Code.

The Console is a control plane over the existing GAF operations. Changes to the Brain go through the framework's operational scripts, and build work goes through the GAF skills. The Console never writes governed files directly.

## Planned for version 1

- Electron app for macOS and Windows, written in TypeScript with a React UI
- Base tier only: flat-file Brain, local `Test/` and `Production/` folders, and local logs
- Manual runs only; scheduled tasks are not run automatically

## Installing a test version

There is no public release yet. The test installers aren't signed by a known developer, so macOS and Windows show a warning.

Download them from GitHub: **Actions** > **Installers** > the latest run > **Artifacts**. You need to be signed in to GitHub. To build them yourself, run `pnpm package`; the result is in `apps/desktop/release`. Build the Windows installer on Windows.

Running tasks also needs [Node](https://nodejs.org) on the computer.

**Mac**

1. Open the `.dmg` file (`arm64` for Apple Silicon, `x64` for Intel) and drag GAF Console to Applications.
2. The app uses read-only mode by default. For developer mode, run this before you open it the first time. It replaces an existing config file:

   ```bash
   mkdir -p ~/Library/Application\ Support/GAF\ Console && echo '{ "mode": "developer" }' > ~/Library/Application\ Support/GAF\ Console/config.json
   ```

3. Open the app. When macOS blocks it, open **System Settings** > **Privacy & Security** and select **Open Anyway**.

**Windows**

1. Open the `.exe` file. When Windows shows a warning, select **More info** > **Run anyway**.
2. Choose whether you'll use or develop automations. This sets the mode.

For a silent install, use `/S`, with `/MODE=developer` if needed. Installing a new version keeps the existing mode.

## Development

You need Node 24 or later. The pnpm version is pinned in `package.json`; `corepack enable` makes it available.

```bash
corepack enable
pnpm install
pnpm dev
```

`pnpm check` runs everything CI runs: formatting, linting, type checks, unit tests, a build, and end-to-end tests.

| Folder             | Contents                                                                  |
| ------------------ | ------------------------------------------------------------------------- |
| `packages/core`    | `@gaf/console-core`: GAF logic and the IPC contract. No Electron imports. |
| `apps/desktop`     | Electron main process, preload, build config, and end-to-end tests        |
| `apps/ui`          | React UI. It reaches the main process only through `window.gaf`.          |
| `sample-workspace` | Example Brain and library for tests and demos                             |

To add an IPC call, add its channel to `IpcContract` and its method to `GafApi` in `packages/core/src/ipc`, then implement it in `apps/desktop/src/main/ipc.ts` and `apps/desktop/src/preload/index.ts`.

## Running tasks

The app runs a task with the user's own Node, in the task's folder. It keeps a record and the output of its last 500 runs in the `runs` folder of its data folder, and never changes the logs that tasks write.

- Stopping a run also ends everything that the task started. On macOS and Linux, the task first gets five seconds to finish by itself. On Windows, it ends at once.
- Closing the window doesn't stop running tasks. Quitting the app asks first.
- A task gets the same environment variables as the app. An app opened from Finder or the Dock doesn't have the variables that are set in the shell's startup files.

### Files of a task

The **Files** tab of a task shows the files that it reads and writes on this computer. The folders come from `local_files` in the task's `manifest.yaml`, or else from `local_filesystem` in the workspace's `project-config.yaml`. The rules are in the framework's `docs/operational-workflows.md`, section 0.

- If a folder depends on a value of the run, such as `work/{env}/{client_id}/{task_id}`, the user chooses one of the existing folders, or enters a new client.
- If neither file defines a folder, the app doesn't guess: it says so, and offers no **Add files**. In a session, Claude suggests a folder and asks.
- **Add files** copies the chosen files to the input folder, and creates it if needed. It asks before it replaces a file. **Open folder** shows the folder in Finder or Explorer.
- The app refuses folders outside the library and in `Test`, `Production`, `shared`, and `logs`, also through links.
- Read-only users only see and add production files.
- A deploy doesn't copy these files. In a new workspace, Git ignores the `work` and `imports` folders.

## Changing tasks

In developer mode, a task goes through these steps:

1. **New task:** the user enters a name and pastes what the task owner wrote. Claude writes the definition as a draft, marks what is missing as `TODO`, and asks about it. Input files that the user adds here are copied to the task's input folder in Test, so that Claude can read them.
2. **Approve and start development:** possible once the definition has an owner, complexity, goal, success measure, data source, required fields, trigger, steps, constraints ("none" is fine), and output. This sets `APPROVED` and then `IN_DEVELOPMENT`, and updates the catalog with the definition's values.
3. **Validate with Claude:** Claude goes through the Phase 3 checklist and saves a report with its proof. The app adds how the last Test run went. The user reads both and confirms with **Mark as validated**.
4. **Deploy:** possible only while the report is about the task's current files. After any other change, the app asks to validate again.

**Start an update** takes the Test copy of a deployed task back to draft, and the same steps follow. Production keeps the old version until the deploy, and read-only users see no difference. The task's page shows both, such as "In production: version 1.0.0" and "Update: In development". **Cancel update** gives the update up with `cancel-update.js`: the catalog describes the production version again, and the changes in Test are kept.

Validation reports are in `validations.json` in the app's data folder, so they belong to one computer. A task that was validated elsewhere must be validated again before this app deploys it. The framework's scripts don't know about the reports: running them in a terminal skips this check.

The app can also register a folder that isn't in the catalog, move tasks through their lifecycle, deploy them, and publish shared libraries. It does this only by running the workspace's own scripts in `gaf-core-knowledge/scripts`, and it shows each command for confirmation first. Every such change is recorded in `actions.jsonl` in the app's data folder.

The scripts need their packages once per workspace: `npm install --prefix <core knowledge folder>/scripts`. A workspace that the app created already has them.

### Creating a workspace

In developer mode, **Workspaces** > **Create a new one** makes a workspace for a new project. The user enters a name and chooses where to create it. This needs Node and an internet connection, but not Git.

- The app downloads the latest `main` version of [gaf-core-knowledge](https://github.com/miguel-carrera/gaf-core-knowledge) and [gaf-automations-library](https://github.com/miguel-carrera/gaf-automations-library), and puts both in a new folder. "My shop" becomes `my-shop/my-shop-core-knowledge` and `my-shop/my-shop-automations-library`.
- It sets the library's folder name in `project-config.yaml`, creates the `logs` folders, a `package.json`, and the log writer's `config.json`, and installs the packages of the framework's scripts with npm. If npm fails, the workspace is still created, and the app shows the command when it needs a script.
- It never uses a folder that already exists. If something else fails, it leaves nothing behind.
- The new folders aren't Git repositories. Config files with keys are left to the user.

## Running tasks

**Run now** always runs the production version, so it's only shown once a task is deployed. Developers also have **Run in Test**, which runs the task's copy in `Test`.

If the task's `manifest.yaml` lists `parameters`, the app shows a form first. Test and Production each use the list of their own version.

```yaml
parameters:
  - name: period # The task receives it as: node run.js --period 08-2026
    label: Month
    type: month # text, number, date, month, or list
    required: true
    default: last-month # For a date: today or yesterday. For a month: this-month or last-month. Or a value.
    format: MM-YYYY # Only for a date or a month. Without it: YYYY-MM-DD or YYYY-MM.
  - name: carrier
    label: Carrier
    type: list
    options: [UPS, DHL]
    help: 'Empty: all carriers'
```

- The app checks the values before the task starts. An optional value that is empty isn't passed.
- The values are kept in the run history, so passwords and keys don't belong here.
- A task that reads parameters without listing them starts without any, because the app can't detect that. The validation checks the list against the code.

## Tools

In developer mode, the Tools screen shows the programs that the app and its tasks use, whether they are installed, and how to get the missing ones. The app never installs anything itself.

| Tool                         | Needed                        | For                                                  |
| ---------------------------- | ----------------------------- | ---------------------------------------------------- |
| Node.js 18 or later          | Yes                           | Running tasks and the framework's scripts            |
| Claude Code 2.1.353 or later | Yes, to develop               | Creating, changing, and validating tasks             |
| Git                          | No                            | Downloading the framework and keeping a history      |
| Python 3                     | Only if the workspace uses it | Tasks written in Python, which the app can't run yet |

## Sessions with Claude

In developer mode, users can work on a task with Claude: they open the task and select Work with Claude. The Sessions screen lists all sessions, and can also start one about the whole workspace. Sessions run the user's own [Claude Code](https://code.claude.com/docs), version 2.1.353 or later, with the user's own sign-in. It isn't part of the app or its installer: each user installs it. The app never sees or stores credentials, and it shows whether sessions use a Claude plan or are billed to an API key.

- Claude Code asks before it changes files, runs commands that aren't read-only, or reaches files outside the workspace. The app passes on every question and never answers one itself. On Windows, an allowed command isn't confined to the workspace.
- Claude can only edit the task's documents until the user approves the definition, and no file of a deployed task until an update starts. Commands still need the user's permission, with a warning, because the app can't tell what a command will change.
- Claude can ask to register the task, start an update, approve the definition, or mark the task as validated. The app checks the same rules as for its own buttons, shows what Claude wants, and runs the framework's script if the user allows it. Only the user can deploy or retire a task, or publish a library. The app refuses direct edits of the task catalog and commands that visibly start those scripts.
- Once a task is in development, a change of its `task-definition.md` in a task's session must be approved in the app. Until then, the app refuses Claude's other changes, and the task can't move to its next lifecycle step. The app compares the file with the last approved text, so one allowed command that changes both the definition and the code is only noticed afterwards. Sessions about the whole workspace don't have this check.
- The app warns when Claude wants to edit another task, a shared library, core knowledge, or a place outside the workspace. For commands, it only sees the paths that are written in them.
- Claude can never change the code in `Production`, and the user can't allow it: that code only changes through a deploy. On macOS, the system limits below enforce this. Windows has no such rule. There, the app refuses edits in that folder and commands that name it, and reports any production file that changed during a session.
- Claude can't open or change `config.json` in the shared clients (`shared/clients`), also for Test, and the user can't allow it. These files hold the user's keys, and only the user fills them in. The code of a task can still read them when Claude runs it.
  - On macOS, the system enforces this: only Node can read these files, and nothing in a session can change them. A script that prints a key would still show it to Claude, so check what a script does before you allow it.
  - On Windows, Claude Code refuses to open them with its own tools, but a command that reads many files at once, such as a search, can still show their content.
  - This doesn't cover keys in other places, such as token files or old versions in Git.
- On macOS, the system (`sandbox-exec`) keeps Claude Code, and everything it starts, inside the workspace:
  - It can only change the workspace, temporary files, package caches such as `~/.npm`, and Claude Code's own files. The task catalog and Claude Code's settings are locked too.
  - It can't read the rest of the home folder or other disks. The exceptions are developer tools and their settings, which include `~/.npmrc`, and `package.json`, `.git`, and `CLAUDE.md` in the folders above the workspace.
  - It can't open other apps or start background jobs. It can still use the internet and read the system's own files.
  - The user can't allow an exception. Files from elsewhere must be added to the workspace, for example in the task's **Files** tab, and a task that uses files outside it is tested with **Run in Test**, which has no such limits.
- Sessions use the GAF skills in `apps/desktop/plugin`. They don't load the user's or the workspace's own Claude Code settings, hooks, `CLAUDE.md` files, or MCP servers.
- Each session is saved in the `sessions` folder of the app's data folder. Claude Code keeps its own copy, which it needs to continue a session.
- Only one session at a time can work in a workspace. Closing the window doesn't stop it.

To update the skills, build `gaf-plugin`, delete `apps/desktop/plugin`, and unpack the new version:

```bash
unzip ../gaf-plugin/dist/gaf.plugin -x README.md -d apps/desktop/plugin
```

The app starts Claude Code with its documented command line (`claude --print`). For permission questions and its own tools, it runs a small server that only accepts connections from this computer, with a key that changes with every message.

### Adding another AI

`packages/core/src/sessions` holds the sessions and their rules, and doesn't depend on Claude Code. `packages/core/src/claude` holds the connector for it. Another AI needs its own connector (see `sessions/connector.ts`) and a way to find it on the computer. A connector must ask the app before every change: an AI that can change files without asking can't be used here.

## Modes

The app reads `config.json` from its data folder when it starts. The Workspaces screen shows the full path. If the file doesn't exist, the app creates it in read-only mode.

```json
{ "mode": "readonly" }
```

| Mode        | What the user can do                                                      |
| ----------- | ------------------------------------------------------------------------- |
| `readonly`  | View production tasks and run them                                        |
| `developer` | View and run every task, create, change, and deploy tasks, and use Claude |

The mode can only be changed in this file, not in the app. It is meant to be set when the app is installed: the Windows installer asks for it, and on a Mac the file is put in place before the first start. Restart the app after changing the file. If the file has a mistake, the app uses read-only mode and shows the problem.

The mode prevents accidental changes. It is not access control: anyone who can edit the file can change the mode.

## Related repositories

- `gaf-core-knowledge`: the Brain (framework spec, registries, and operational scripts)
- `gaf-automations-library`: the Hands (automations and shared libraries)
- `gaf-claude-plugin`: the GAF skills for Claude Code

## License

Apache 2.0. See [LICENSE](LICENSE). The app is provided as is, without any warranty, and you use it at your own risk.

This is an independent project. It isn't made, endorsed, or supported by Anthropic. Claude Code isn't included. If you use it with this app, you need your own account or API key, and you are responsible for following [Anthropic's terms](https://code.claude.com/docs/en/legal-and-compliance).
