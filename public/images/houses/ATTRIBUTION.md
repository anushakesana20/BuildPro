# House gallery images — attribution and licensing

All images in this folder are **generated illustrations**, not photographs.

* Source: rendered by BuildPro itself (`src/utils/render/houseViews.ts`) from floor-plans produced by the BuildPro floor-plan
  engine, using the same room, door, window and courtyard geometry as the 2D plan, the 3D viewer and the quantity take-off.
* Re-generate with: `npx tsx scripts/generate-house-gallery.ts`.
* No third-party images, photographs, stock art, fonts or icons are included, so there is no external licence or attribution
  requirement. The files are part of the BuildPro project and carry the project's own licence.
* Each building type's views (front, right, rear, left, top, perspective) are views of ONE generated building. A view that could
  not be drawn is omitted (see `src/data/houseGallery.generated.ts`), never replaced by an unrelated image.
* They illustrate a sample plan (40 x 60 ft plot, road to the south) for comparison between building types; they are not a
  design for any specific plot.

## Entries
* **Modern House** (`modern-house`): Perspective, Front, Right, Rear, Left, Top — Sample: 1 floor(s), 3 bed / 2 bath, 40 x 60 ft plot, road south (comparable requirements across the ten core types).
* **Luxury House** (`luxury-house`): Perspective, Front, Right, Rear, Left, Top — Sample: 1 floor(s), 3 bed / 2 bath, 40 x 60 ft plot, road south (comparable requirements across the ten core types).
* **Farmhouse** (`farmhouse`): Perspective, Front, Right, Rear, Left, Top — Sample: 1 floor(s), 3 bed / 2 bath, 40 x 60 ft plot, road south (comparable requirements across the ten core types).
* **Contemporary House** (`contemporary-house`): Perspective, Front, Right, Rear, Left, Top — Sample: 1 floor(s), 3 bed / 2 bath, 40 x 60 ft plot, road south (comparable requirements across the ten core types).
* **Kerala-Style House** (`kerala-house`): Perspective, Front, Right, Rear, Left, Top — Sample: 1 floor(s), 3 bed / 2 bath, 40 x 60 ft plot, road south (comparable requirements across the ten core types).
* **Courtyard House** (`courtyard-house`): Perspective, Front, Right, Rear, Left, Top — Sample: 1 floor(s), 3 bed / 2 bath, 40 x 60 ft plot, road south (comparable requirements across the ten core types).
* **1 BHK** (`1bhk`): Perspective, Front, Right, Rear, Left, Top — Sample: 1 floor(s), 1 bed / 1 bath, 40 x 60 ft plot, road south.
* **2 BHK** (`2bhk`): Perspective, Front, Right, Rear, Left, Top — Sample: 1 floor(s), 2 bed / 2 bath, 40 x 60 ft plot, road south.
* **3 BHK** (`3bhk`): Perspective, Front, Right, Rear, Left, Top — Sample: 2 floor(s), 3 bed / 3 bath, 40 x 60 ft plot, road south.
* **4 BHK** (`4bhk`): Perspective, Front, Right, Rear, Left, Top — Sample: 2 floor(s), 4 bed / 3 bath, 40 x 60 ft plot, road south.
* **Duplex** (`duplex`): Perspective, Front, Right, Rear, Left, Top — Sample: 2 floor(s), 3 bed / 2 bath, 40 x 60 ft plot, road south (comparable requirements across the ten core types).
* **Modern Villa** (`villa`): Perspective, Front, Right, Rear, Left, Top — Sample: 1 floor(s), 3 bed / 2 bath, 40 x 60 ft plot, road south (comparable requirements across the ten core types).
* **Traditional Indian House** (`traditional`): Perspective, Front, Right, Rear, Left, Top — Sample: 1 floor(s), 3 bed / 2 bath, 40 x 60 ft plot, road south (comparable requirements across the ten core types).
* **Compact House** (`compact`): Perspective, Front, Right, Rear, Left, Top — Sample: 1 floor(s), 3 bed / 2 bath, 40 x 60 ft plot, road south (comparable requirements across the ten core types).
* **Rental / Investment House** (`rental`): Perspective, Front, Right, Rear, Left, Top — Sample: 2 floor(s), 4 bed / 3 bath, 40 x 60 ft plot, road south.
