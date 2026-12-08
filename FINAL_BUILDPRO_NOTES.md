# BuildPro – final project handoff

## Run locally (Windows PowerShell)

1. Extract the ZIP.
2. Open a terminal in the `project` folder (the folder containing `package.json`).
3. Run `npm.cmd install`.
4. Run `npm.cmd run dev`.
5. Open the Local URL printed by Vite.

## Floor-plan canvas correction

The floor-plan engine stores room geometry relative to the buildable-area origin, while the SVG canvas uses plot coordinates. The canvas now explicitly converts room, door, window, furniture and room-edit coordinates between those coordinate systems. This fixes the offset that drew rooms in the wrong position relative to the setback/buildable boundary.

## Database safety

This package does not require a database migration for the canvas coordinate correction. Do not run `supabase db push` or `supabase db reset` for this change.

## Important limitation

This correction fixes a coordinate-system/rendering defect. It does not certify the generated plan as construction-ready. Generated plans remain preliminary concepts and should be reviewed by a qualified local architect/engineer before construction or permit submission.
