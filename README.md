# speed400-encyclopedia

A small, high-polish 3D interactive encyclopedia of the Triumph Speed 400.

Built with a three-agent pipeline:

- **Gemini** — reference plates (`refs/`)
- **ChatGPT Astra 6.3** — headless Blender `bpy` assets, PBR shaders and QA (`pipeline/`, `qa/`, `public/assets/`, `src/shaders/`)
- **Claude Fable** — Three.js / React Three Fiber runtime, part-interaction graph and HUD (`data/`, `src/app/`, `src/components/`, `src/store/`)

**Read [`CONTRACT.md`](CONTRACT.md) first.** It pins the tech stack, scale and coordinate system,
folder ownership, and the mesh-node naming that links the models to `data/parts_catalog.json`.

## Git LFS

Models, textures, HDRIs and reference/QA images are stored in Git LFS (see `.gitattributes`).
Run `git lfs install` once before cloning or committing.
