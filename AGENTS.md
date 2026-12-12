# AGENTS Instructions

## Development

- Always run Python code in the project's virtual environment (`.venv`).
- Always navigate to the `ui` folder or use command line arguments (if applicable) to point to the `ui` folder when running commands related to the frontend, e.g. `npm run --prefix ui test`.
- Specifications of the i18n framework can be found at `ui/src/i18n/README.md`.
- `ui/src/i18n/generated` contains programmatically generated localization files and should not be manually edited.

## Typecheck / Linting

- Use `pyrefly check` to run type checking on the Python code.
- Use `npm run typecheck` to run type checking and `npm run lint` to run linting on the frontend code.

## Testing

- Use `unittest` to run Python tests.
- Use `npm run test` to run frontend tests.
- To focus on one step, run test with filtering: `npm run test -- "<filename>"`.

## Communication

- Do not modify the codebase unless the user explicitly requests it. For example, "Why does...?" or "Do you think...?" should be interpreted as a discussion, not a request to change the code. If the discussion reveals a bug or an improvement, you may provide suggestions and ask the user for confirmation to make the change.
