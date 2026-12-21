# GAF Console

A desktop app for creating, governing, and monitoring automations built with the Gitarius Automation Framework (GAF).

**Status:** early development. The app opens an empty window; it can't open a GAF workspace yet.

The Console is a control plane over the existing GAF operations. Changes to the Brain go through the framework's operational scripts, and build work goes through the GAF skills. The Console never writes governed files directly.

## Planned for version 1

- Electron app for macOS and Windows, written in TypeScript with a React UI
- Base tier only: flat-file Brain, local `Test/` and `Production/` folders, and local logs
- Manual runs only; scheduled tasks are not run automatically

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

## Changing tasks

In developer mode, the app can register tasks, move them through their lifecycle, deploy them, and publish shared libraries. It does this only by running the workspace's own scripts in `gaf-core-knowledge/scripts`, and it shows each command for confirmation first. Every change is recorded in `actions.jsonl` in the app's data folder.

The scripts need their packages once per workspace: `npm install --prefix <core knowledge folder>/scripts`.

## Modes

The app reads `config.json` from its data folder when it starts. The Workspaces screen shows the full path. If the file doesn't exist, the app creates it in read-only mode.

```json
{ "mode": "readonly" }
```

| Mode        | What the user can do                                          |
| ----------- | ------------------------------------------------------------- |
| `readonly`  | View production tasks and run them                            |
| `developer` | View and run every task, and create, change, and deploy tasks |

The mode can only be changed in this file, not in the app. It is meant to be set when the app is installed: put the file in place before the first start for users who need developer mode. Restart the app after changing the file. If the file has a mistake, the app uses read-only mode and shows the problem.

The mode prevents accidental changes. It is not access control: anyone who can edit the file can change the mode.

## Related repositories

- `gaf-core-knowledge`: the Brain (framework spec, registries, and operational scripts)
- `gaf-automations-library`: the Hands (automations and shared libraries)
- `gaf-claude-plugin`: the GAF skills for Claude Code

## License

Apache 2.0. See [LICENSE](LICENSE).
