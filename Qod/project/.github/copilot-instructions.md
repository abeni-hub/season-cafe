# SEASON CAKE Business System: rules for the agent
- Stack: Vite + React (+ TypeScript if present). Route base: /bms. Dev server: localhost:5173.
- Keep the brand: cream background, dark green sidebar, brown accents, serif headings.
- Ethiopian calendar + Gregorian, ETB currency, EN/Amharic. ALL new text goes through the existing i18n; no hardcoded strings.
- Use the existing store/selectors and components. No hardcoded data. Reuse before creating.
- Do not touch product images. Do not change business logic unless the task requires it.
- Permissions must be enforced in the data/selector layer, not only in the UI.
- Accessibility: AA contrast, visible focus, aria-labels on icon buttons, keyboard-navigable rows.
- Work in small steps. After each phase run `npm run build` (and lint/test if present), fix errors, then STOP and summarize in max 10 lines.
- Never commit, delete files, or install packages without asking.
- When writing UI, follow the frontend-design skill.

UI quality rules (apply to every page):
- Never allow wrapped order numbers, dates, badges or button labels. Use nowrap, fixed column widths and truncate.
- One primary action per row; secondary actions in a "⋯" menu.
- One date format: Ethiopian primary, Gregorian secondary. No ISO dates, no native mm/dd/yyyy pickers.
- Reuse the shared DataTable, Badge, FilterBar and PageHeader components. Do not create one-off table styling.
- A UI task is not finished until you have looked at Playwright screenshots at 1920px, 1366px and 768px and confirmed no overlap, clipping or wrapping.