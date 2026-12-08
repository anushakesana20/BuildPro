# Merge notes — BuildPro (main) + Bolt reference gallery

Main project: `BuildPro_Production_Ready.zip`. Reference: `project-bolt-sb1-jsouzbe9.zip` (gallery UI + genuine photographs).

## What was kept untouched
Floor-plan engine (`src/utils/floorplan/*`), 2D canvas, 3D scene geometry, Supabase client/auth/db layer, all six migrations
(none added, none edited, none run), edge function, ML service, admin/materials/labour pages, project save/reopen.

## What came from Bolt
* Card + gallery-dialog UI (`HouseTypeSelection.tsx`, new `HouseGalleryModal.tsx`, `HouseCardImage.tsx`).
* Photograph URLs and photographer names from Bolt `src/data/constants.ts`, copied **verbatim by script**
  (`scripts/extract-house-photos.mjs` -> `src/data/housePhotos.generated.ts`; the script asserts every URL occurs in the source).

## Photograph policy
* Bolt labelled photographs from different Pexels ids as "Front / Left / Rear ..." of one house. That is not verified, so the labels
  are NOT carried over. Photographs are numbered ("1 / 6") and described as reference images that may show different homes.
* Only the card photograph has a credit in the source, so only it is credited by name; other photographs say "photographer not recorded".
  Bolt's placeholder credit "Pexels User" (Duplex) is not shown as a name.
* A photograph listed under more than one building type in the source is kept only as a card photo, never as an extra (4 dropped).
* Mapping Bolt -> BuildPro type: 1bhk, 2bhk, 3bhk, 4bhk, duplex, traditional, compact, rental, farmhouse 1:1;
  contemporary -> contemporary-house; kerala -> kerala-house; courtyard -> courtyard-house;
  villa ("Villa / Luxury House") -> villa AND luxury-house.
* No photograph: `modern-house` (no matching Bolt type). Not merged: Bolt's minimalist, independent, rowhouse, apartment
  (BuildPro's engine has no matching building types; adding them would change the engine).
* Fallbacks: photo fails -> generated illustration -> plain placeholder. Cards crop photos (object-cover); the dialog never crops (object-contain).

## 3D
`src/utils/render/cameraViews.ts` computes camera poses. Front/Rear/Left/Right/Top/Perspective only move the camera around the same model.
Fixed: "Front" was always the +Z side; it is now the road side (`plan.frontWall`) for every road direction, matching the 2D plan and the
generated elevations. Legacy ids `back` / `isometric` still work.

## Not verified
See the final report: no live Supabase, no real browser/WebGL run, no network fetch of the Pexels URLs.
