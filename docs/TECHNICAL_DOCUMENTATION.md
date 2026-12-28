# Building Layout Planner: technical documentation

Detailed reference for developers: architecture, features, data model, API, algorithms, configuration and known gaps. For a short introduction and setup steps, see the [README](../README.md).

> **How to read this document.** Everything below was written from the source code of this repository. Where the code could not prove a behaviour, the text says **Needs verification**. A static reading cannot prove that a feature works in a running application; the automated tests listed in [section 13](#13-testing-debugging-and-troubleshooting) are the runtime evidence that exists (they were run on 2026-10-16: 50 backend tests passed, 80 unit tests passed, and 69 of 70 browser tests passed on the last full run).


---

## Table of contents

1. [Project overview](#1-project-overview)
2. [Technology stack](#2-technology-stack)
3. [Repository and folder structure](#3-repository-and-folder-structure)
4. [Feature-by-feature documentation](#4-feature-by-feature-documentation)
   - [A. Project management](#a-project-management) · [B. Site layout and placement](#b-site-layout-and-building-placement) · [C. Apartment templates](#c-apartment-and-floor-templates) · [D. 2D floor-plan editor](#d-2d-floor-plan-editor-template-review-workspace) · [E. Image detection and OCR](#e-image-based-floor-plan-detection-and-tracing) · [F. 3D visualization](#f-3d-building-visualization) · [G. Floors and towers](#g-floor-and-tower-management) · [H. UI and navigation](#h-user-interface-and-navigation) · [I. Authentication](#i-authentication-and-user-accounts) · [J. Validation and errors](#j-validation-and-error-handling) · [K. Other features](#k-other-discovered-features)
5. [Important code files and function reference](#5-important-code-files-and-function-reference)
6. [Data models and relationships](#6-data-models-and-relationships)
7. [API and backend flow](#7-api-and-backend-flow)
8. [Core techniques and algorithms](#8-core-techniques-and-algorithms)
9. [State management and data flow](#9-state-management-and-data-flow)
10. [Installation and local development](#10-installation-and-local-development)
11. [Configuration and environment variables](#11-configuration-and-environment-variables)
12. [Security, performance and limitations](#12-security-performance-and-limitations)
13. [Testing, debugging and troubleshooting](#13-testing-debugging-and-troubleshooting)
14. [Feature status and implementation gaps](#14-feature-status-and-implementation-gaps)
15. [Developer guide: where to make changes](#15-developer-guide-where-to-make-changes)
16. [Improvement ideas](#16-improvement-ideas-proposals-not-implemented)
17. [Glossary](#17-glossary)

---

## 1. Project overview

### What it does
Building Planner is a browser application with a Spring Boot backend. A logged-in user owns *projects*; each project has one rectangular *site* (width × length in metres). On the site the user places:

* **Towers** (apartment buildings): a number of floors, a floor height, a number of apartments per floor, and an *apartment mix* (percentages of apartment templates). The building's footprint is generated from the templates.
* **Parking areas** and **basements**: plain rectangles (a basement also has levels and a level height).

*Apartment templates* describe one apartment: either a plain rectangle (width × length) or a real outline with internal walls and labelled rooms taken from a floor-plan picture. Three built-in templates (2/3/4 BHK) are seeded at start-up.

### Problem solved and intended users
It lets a student or designer lay out a building complex quickly, check simple placement rules (inside the site, no overlap, minimum gap), and see the result in 3D, using real apartment outlines rather than boxes. There are no user roles beyond "owner of my own data" (no admin/role concept exists in [`User.java`](../backend/src/main/java/com/college/building/user/User.java)).

### Capabilities and limits (short)
* Detects an outer footprint and straight internal walls from a clean, dark-on-light picture, always as an editable **draft**; optional text recognition suggests room names. Doors, windows, curved walls and diagonal walls are **not** detected ([`extraction.js`](../frontend/src/planner/extraction.js) extracts only axis-aligned wall runs; there is no door/opening model anywhere).
* Corridor, lift and stairs are generated from the apartment mix, not stored as objects; one site per project; no multi-user collaboration; no export (PDF/IFC/OBJ) was found.

### User journey
1. **Sign up / log in** ([`Signup.jsx`](../frontend/src/pages/Signup.jsx), [`Login.jsx`](../frontend/src/pages/Login.jsx)) → **Dashboard** ([`Dashboard.jsx`](../frontend/src/pages/Dashboard.jsx)) lists projects.
2. **New project**: name + site size ([`CreateProjectDialog.jsx`](../frontend/src/components/CreateProjectDialog.jsx)) → `POST /api/projects` → opens the planner.
3. **Planner** ([`SiteEditor.jsx`](../frontend/src/pages/SiteEditor.jsx)): add a Tower / Parking / Basement (click or drag), move / rotate / resize, edit floors, choose apartment templates, check problems; switch 2D ⇄ 3D; **Save** → `PUT /api/projects/{id}/layout`.
4. **Templates** page ([`Templates.jsx`](../frontend/src/pages/Templates.jsx)): browse, create with the five-step wizard ([`TemplateWizard.jsx`](../frontend/src/components/templates/TemplateWizard.jsx)), edit, archive, delete.
5. **Reopen** a project from the dashboard: the saved layout, with each building's template snapshot, is loaded.

### Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (React 18 + Vite)"]
    UI["Pages and components<br/>pages/, components/"]
    PL["Pure planner logic<br/>planner/*.js"]
    TH["three/*.jsx<br/>React Three Fiber"]
    SV["services/*.js<br/>Axios client"]
    OCR["tesseract.js worker<br/>public/ocr"]
  end
  subgraph Server["Spring Boot 3.3 (port 8080)"]
    SEC["Security filters<br/>SessionAuthFilter, CsrfOriginFilter"]
    CTL["REST controllers<br/>/api/..."]
    SVC["Services and rules<br/>TemplateService, BuildingService,<br/>GeometryRules"]
    REP["Spring Data JPA repositories"]
    FS[("Images of older versions<br/>uploads/")]
  end
  DB[("PostgreSQL<br/>H2 in tests and e2e profile")]
  UI --> PL
  UI --> TH
  UI --> SV
  UI --> OCR
  SV -->|"JSON + HttpOnly cookie + X-CSRF-Token"| SEC
  SEC --> CTL --> SVC --> REP --> DB
  SVC --> FS
```

Frontend and backend only meet through the REST API in [section 7](#7-api-and-backend-flow). All geometry (detection, rooms, layout, validation, 3D) is computed **in the browser**; the server stores the results and re-validates ranges and shapes of what it receives ([`GeometryRules.java`](../backend/src/main/java/com/college/building/template/GeometryRules.java), Bean Validation on request records). The server does **not** recompute layouts or collisions.

---

## 2. Technology stack

Versions come from [`frontend/package.json`](../frontend/package.json) (ranges), `npm ls` (installed) and [`backend/pom.xml`](../backend/pom.xml).

| Category | Technology | Version | Purpose | Actual usage | Relevant files |
|---|---|---|---|---|---|
| Frontend framework | React | 18.3.1 | UI | function components + hooks, `StrictMode` | [`main.jsx`](../frontend/src/main.jsx) |
| Language | JavaScript (ES modules, JSX) | n/a | | No TypeScript found | `frontend/src/**` |
| Build tool / dev server | Vite + `@vitejs/plugin-react` | 5.4.21 / 4.7.0 | bundling, dev server (port 5173) | `npm run dev` / `build` | [`vite.config.js`](../frontend/vite.config.js) |
| Package manager | npm | lock file present | | `package-lock.json` | [`package.json`](../frontend/package.json) |
| UI components | In-house (`ui/`) + `lucide-react` | 0.453.0 | buttons, dialogs, tooltips, toasts, icons | no third-party component library | [`ui/`](../frontend/src/ui) |
| Styling | Plain CSS with design tokens | n/a | | no Tailwind / CSS-in-JS | [`styles/`](../frontend/src/styles) |
| Routing | `react-router-dom` (data router) | 6.30.6 | pages, protected routes, leave-page blocker | `createBrowserRouter`, `useBlocker` | [`App.jsx`](../frontend/src/App.jsx) |
| State management | React `useState` with a hand-written history object, Context | n/a | | no Redux / Zustand found; auth in Context, planner state in `SiteEditor` | [`SiteEditor.jsx`](../frontend/src/pages/SiteEditor.jsx), [`AuthContext.jsx`](../frontend/src/context/AuthContext.jsx) |
| HTTP | Axios | 1.20.0 | API calls, CSRF header, 401 handling | one shared instance | [`services/api.js`](../frontend/src/services/api.js) |
| 2D drawing | Hand-written SVG in React | n/a | site plan and floor-plan editor | no canvas / Konva / Fabric library | [`Canvas2D.jsx`](../frontend/src/components/planner/Canvas2D.jsx), [`ReviewWorkspace.jsx`](../frontend/src/components/floorplan/ReviewWorkspace.jsx) |
| 3D | `three` + `@react-three/fiber` + `@react-three/drei` | 0.169.0 / 8.18.0 / 9.122.0 | site scene, building models, unit preview | `Canvas`, `OrbitControls`, `Edges`, `Html` | [`three/`](../frontend/src/three) |
| Geometry algorithms | Own implementations | n/a | triangulation, overlap, distance, point-in-polygon, flood fill, tracing | no external geometry library found | [`geometry.js`](../frontend/src/planner/geometry.js), [`extraction.js`](../frontend/src/planner/extraction.js), [`rooms.js`](../frontend/src/planner/rooms.js) |
| Image processing / detection | Own pixel code (Otsu, morphology, tracing) on canvas `ImageData` | n/a | footprint + wall detection | runs in the browser | [`extraction.js`](../frontend/src/planner/extraction.js), [`utils/images.js`](../frontend/src/utils/images.js) |
| OCR | `tesseract.js` + `@tesseract.js-data/eng` | 7.0.0 / 1.0.0 | optional room-name suggestions | worker, core and model copied to `public/ocr` | [`ocr.js`](../frontend/src/planner/ocr.js), [`scripts/copy-ocr-assets.mjs`](../frontend/scripts/copy-ocr-assets.mjs) |
| Backend framework | Spring Boot (web, data-jpa, security, validation, mail) | 3.3.4 | REST API | | [`backend/pom.xml`](../backend/pom.xml) |
| Language | Java | 21 | | `java.version` 21 | [`pom.xml`](../backend/pom.xml) |
| Build | Maven (parent POM aggregates `backend`) | n/a | | no Maven wrapper script committed | [`pom.xml`](../pom.xml) |
| Database | PostgreSQL (runtime), H2 (tests and `e2e` profile) | PostgreSQL 18 used locally; drivers managed by Spring Boot | | Hibernate `ddl-auto=update` | [`application.properties`](../backend/src/main/resources/application.properties) |
| Data access | Spring Data JPA / Hibernate | via Boot | | repositories + JPQL | [`*Repository.java`](../backend/src/main/java/com/college/building) |
| Authentication | Server-side sessions in an HttpOnly cookie, BCrypt (cost 12), custom CSRF | n/a | | no JWT (removed), no OAuth | [`auth/`](../backend/src/main/java/com/college/building/auth), [`config/`](../backend/src/main/java/com/college/building/config) |
| Validation | Jakarta Bean Validation on request records + hand-written rules | via Boot | | | [`SaveLayoutRequest.java`](../backend/src/main/java/com/college/building/building/SaveLayoutRequest.java), [`GeometryRules.java`](../backend/src/main/java/com/college/building/template/GeometryRules.java), [`validation.js`](../frontend/src/planner/validation.js) |
| File storage | Local directory (`app.storage.dir`) | n/a | uploaded floor-plan images | key = random UUID + extension | [`StorageService.java`](../backend/src/main/java/com/college/building/storage/StorageService.java) |
| E-mail | `spring-boot-starter-mail` (optional) | via Boot | password-reset links | falls back to a text file | [`ResetMailer.java`](../backend/src/main/java/com/college/building/auth/ResetMailer.java) |
| Testing | JUnit 5 + MockMvc (H2); Vitest; Playwright | Vitest 2.1.4, Playwright 1.48.2 | | | [section 13](#13-testing-debugging-and-troubleshooting) |
| Logging / errors | SLF4J in a few classes; `GlobalExceptionHandler`; React router error element | via Boot | | no logging configuration file found | [`GlobalExceptionHandler.java`](../backend/src/main/java/com/college/building/exception/GlobalExceptionHandler.java) |
| Deployment | `prod` Spring profile only | n/a | | **No Dockerfile, CI or deployment scripts found** | [`application-prod.properties`](../backend/src/main/resources/application-prod.properties) |
| Lint / format | Not found | n/a | | no ESLint/Prettier configuration (a few `eslint-disable` comments exist in source) | n/a |
| Form / validation libraries, GraphQL, WebSockets | Not found | n/a | | | n/a |

---

## 3. Repository and folder structure

```text
.
├── pom.xml                         parent POM (module: backend)
├── README.md  docs/                introduction, this file, screenshots
├── png/                            sample floor-plan pictures to try in the template wizard
├── backend/
│   ├── pom.xml                     Spring Boot 3.3.4, Java 21, profile "e2e" (adds H2)
│   ├── application-local.properties.example   copy to application-local.properties for your DB password
│   └── src/
│       ├── main/java/com/college/building/
│       │   ├── BuildingApplication.java     @SpringBootApplication + @EnableScheduling
│       │   ├── auth/        signup, login, sessions, password reset, current user
│       │   ├── config/      SecurityConfig, SessionAuthFilter, CsrfOriginFilter
│       │   ├── user/        User entity, repository, service
│       │   ├── project/     Project, Site, SiteElement + ProjectController/Service + responses
│       │   ├── building/    Building, TemplateDistribution, SaveLayoutRequest, BuildingService, migrator
│       │   ├── template/    Template, FloorPlanGeometry, GeometryRules, TemplateService, seeder, DTOs
│       │   ├── storage/     StorageService + FileController (floor-plan images)
│       │   └── exception/   exceptions + GlobalExceptionHandler
│       ├── main/resources/  application.properties, application-prod.properties, application-e2e.properties
│       └── test/            TestSupport + 8 test classes (50 tests), application-test.properties
└── frontend/
    ├── index.html, vite.config.js, playwright.config.js, package.json
    ├── .env.example                VITE_API_URL (copy to .env to override the default)
    ├── public/templates/           2bhk/3bhk/4bhk.svg thumbnails of the built-in templates
    ├── public/ocr/                 GENERATED by scripts/copy-ocr-assets.mjs (tesseract worker, core, English model, ~14 MB)
    ├── scripts/copy-ocr-assets.mjs copies those files from node_modules (postinstall / predev / prebuild)
    ├── e2e/                        Playwright specs + helpers (70 tests)
    └── src/
        ├── main.jsx, App.jsx       entry + route table
        ├── pages/                  Login, Signup, ForgotPassword, ResetPassword, Dashboard, Templates, SiteEditor, Settings, ErrorPages
        ├── components/
        │   ├── AppShell.jsx        sidebar + (non-planner) top bar, AccountMenu, ShellMenuButton
        │   ├── planner/            Canvas2D, SiteTree, PlacementPalette, EditorToolbar, inspectors, MixEditor, dialogs
        │   ├── floorplan/          ReviewWorkspace, ImageCanvas, PlanPreview (template wizard editor)
        │   └── templates/          TemplateWizard, TemplateBrowser/Card/Thumb/DetailDialog, ImageUpload
        ├── planner/                PURE logic (no React): geometry, layout, validation, extraction, rooms, ocr, mix, elements ... + unit tests
        ├── three/                  SiteScene, BuildingModel, ElementModel, SitePlane, UnitPreview3D, footprint.js
        ├── hooks/                  useViewport (pan/zoom), useTemplateSearch, useDebounced
        ├── services/               api.js (axios), authService, projectService, templateService
        ├── context/AuthContext.jsx session state
        ├── ui/                     Button, Dialog, DropdownMenu, Feedback, Form, Tabs, Toast, Tooltip
        ├── styles/                 tokens, base, layout, ui, pages, planner CSS
        └── utils/                  images.js (validate/normalise uploads), dates.js
```

Not shown (generated / local): `frontend/node_modules`, `frontend/dist`, `backend/target`, `backend/uploads*` (runtime image storage), `frontend/e2e/screenshots`, `*.log` run logs, `.idea/`.

| Folder | Responsibility | Used by |
|---|---|---|
| `frontend/src/planner/` | Everything that is pure computation: shapes, collisions, layout of a tower, floor-plan detection, rooms, mix rules, OCR matching. Framework-free so it is unit-tested (`*.test.js`). | `pages/SiteEditor`, `components/planner/*`, `components/floorplan/*`, `three/*`, `TemplateWizard` |
| `frontend/src/three/` | Turns the planner's data into three.js objects. | `SiteEditor` (lazy-loaded `SiteScene`), `TemplateWizard` (`UnitPreview3D`) |
| `frontend/src/hooks/useViewport.js` | One pan / zoom model shared by the site plan, the floor-plan editor and the confirmation preview. | `Canvas2D`, `ImageCanvas`, `PlanPreview` |
| `backend/.../template/` | Template storage, geometry validation/normalisation, built-in templates, archive/delete rules. | `TemplateController`, `BuildingService` (snapshots) |
| `backend/.../building/` | Saving a whole layout atomically. | `BuildingController` |

---

## 4. Feature-by-feature documentation

Each feature lists what it does, how it works, the user flow, the frontend and backend implementation, data, key symbols, files, dependencies and status. Line numbers were read from the current source (they will drift; symbol names stay).

### A. Project management

1. **What it does.** Create (name + site size 10-5000 m), list, open, save and delete projects. The dashboard shows totals and filters/sorts.
2. **How it works.** A project owns one `Site`, many `Building`s and many `SiteElement`s. The planner holds the whole layout in memory and sends it all at once on Save; the server replaces the stored layout (`project.getBuildings().clear()` then re-adds) inside one transaction.
3. **Flow.** Dashboard → *New project* → `POST /api/projects` → navigate to `/project/{id}/site` → the planner loads `GET /api/projects/{id}` + the templates its buildings use → edit → Save → `PUT /api/projects/{id}/layout` → the response replaces local state and the "saved" snapshot.
4. **Frontend.** [`Dashboard.jsx:20`](../frontend/src/pages/Dashboard.jsx#L20) (search, sort with default "last updated", totals, delete with confirmation), [`CreateProjectDialog.jsx`](../frontend/src/components/CreateProjectDialog.jsx), [`projectService.js`](../frontend/src/services/projectService.js) (`getProject`, `saveLayout`, `toPlannerBuilding`, `toPlannerElement`), planner load/save in [`SiteEditor.jsx`](../frontend/src/pages/SiteEditor.jsx): `load` [L121](../frontend/src/pages/SiteEditor.jsx#L121), `applyProject` [L113](../frontend/src/pages/SiteEditor.jsx#L113), `performSave` [L360](../frontend/src/pages/SiteEditor.jsx#L360), `handleSave` [L375](../frontend/src/pages/SiteEditor.jsx#L375).
5. **Backend.** [`ProjectController.java:18`](../backend/src/main/java/com/college/building/project/ProjectController.java#L18), [`ProjectService.java`](../backend/src/main/java/com/college/building/project/ProjectService.java) (`createProject` L35, `getProjectDetail` L50, `findProjectOwnedByUser` L65: a project of another user answers **404**), [`BuildingController.saveLayout` L26](../backend/src/main/java/com/college/building/building/BuildingController.java#L26), [`BuildingService.saveLayout` L31](../backend/src/main/java/com/college/building/building/BuildingService.java#L31).
6. **Data.** Tables `projects`, `sites`, `buildings`, `building_template_distribution`, `site_elements` ([section 6](#6-data-models-and-relationships)).
7. **Unsaved changes.** `dirty` = JSON of `{site, buildings, elements}` differs from the last saved JSON; `useBlocker` blocks in-app navigation with a confirmation ([`SiteEditor.jsx:389`](../frontend/src/pages/SiteEditor.jsx#L389)) and a `beforeunload` handler warns on reload. Save errors keep the local state and show a toast ("Could not save the project…"); saving with placement *errors* asks for confirmation (`confirmSave`), but a mix that is not exactly 100 % is refused (`handleSave`, and by the server in `validateMix`).
8. **Status.** Implemented. Projects have no rename or duplicate operation (not found in the controller or UI). The project list is not paginated (`findByUserIdOrderByCreatedAtDesc`).

### B. Site layout and building placement

1. **What it does.** Place towers, parking and basements on the site; move, rotate, resize; get live warnings.
2. **How it works.** Positions are **site coordinates in metres** (x right, z down on screen; y is height in 3D). A building's `x`,`z` is the **centre** of its footprint; `rotation` is degrees clockwise on screen ([`geometry.js`](../frontend/src/planner/geometry.js) header comment documents the convention). The footprint is produced by `buildLayout` ([`layout.js:113`](../frontend/src/planner/layout.js#L113)), rotated and translated by `transformPolygon` ([`geometry.js:22`](../frontend/src/planner/geometry.js#L22)) and validated by `validateAll` ([`validation.js:49`](../frontend/src/planner/validation.js#L49)).
3. **Flow.** Add: click an icon or drag it onto the plan; `addPayload` ([`SiteEditor.jsx:276`](../frontend/src/pages/SiteEditor.jsx#L276)) creates the object (a click uses `findFreeSpot` [L248](../frontend/src/pages/SiteEditor.jsx#L248), which spirals out from the site centre for a spot without errors or warnings; a drop uses the pointer position). While dragging from the palette, `handleHover` [L297](../frontend/src/pages/SiteEditor.jsx#L297) draws a ghost coloured by status.
4. **Frontend.** [`PlacementPalette.jsx`](../frontend/src/components/planner/PlacementPalette.jsx) (three icon buttons, HTML5 drag via [`dragStore.js`](../frontend/src/planner/dragStore.js)), [`Canvas2D.jsx`](../frontend/src/components/planner/Canvas2D.jsx) (move/rotate/resize with pointer capture; `handleItemDown` L124, `handleMove` L152, `handleKeyDown` L232, `cancelGesture` L206), [`SiteScene.jsx`](../frontend/src/three/SiteScene.jsx) (same in 3D). New buildings: `buildingFor` [L220](../frontend/src/pages/SiteEditor.jsx#L220) (5 floors, 4 apartments per floor, the template's floor height, 100 % of the default 2 BHK = system key `default-2bhk`). Parking/basement defaults: [`elements.js`](../frontend/src/planner/elements.js) `ELEMENT_DEFAULTS` (parking 30×12 m; basement 40×30 m, 1 level of 3.2 m).
5. **Backend.** Only persistence: `BuildingService.toBuilding` [L93](../backend/src/main/java/com/college/building/building/BuildingService.java#L93) / `toElement` [L61](../backend/src/main/java/com/college/building/building/BuildingService.java#L61). The server does **not** check overlaps or the site boundary.
6. **Data.** Frontend building: `{id, name, x, y, z, rotation, floors, floorHeight, unitsPerFloor, distribution:[{templateId, percentage, snapshot}]}`. Server: `positionX/Y/Z`, `rotationDeg`, `numberOfFloors`, … ([section 6](#6-data-models-and-relationships)). Parking/basement ids in the frontend are `el-<serverId>` / `el-new-N` so they can never collide with buildings.
7. **Rules.** Grid *Snap* rounds drag positions to whole metres (`roundPosition` in `Canvas2D`, `snapRef` in `SiteScene`); the *15°* toggle, Shift (15°) and Ctrl/Cmd (90°) snap rotation (`snapAngle` [`geometry.js:235`](../frontend/src/planner/geometry.js#L235)). Placement rules are in [section 4J](#j-validation-and-error-handling).
8. **Dependencies.** Templates (C), validation (J), viewport (H), 3D (F).
9. **Status.** Implemented. Resizing exists only for parking/basement (towers are sized by their templates).

### C. Apartment and floor templates

1. **What it does.** A library of apartment layouts used to build towers: browse/search/filter/sort/page, preview, create, edit, archive/restore, delete.
2. **Template data.** One apartment: name, category (`type`, e.g. "2 BHK"), bedrooms, bathrooms, `width`/`length` (m), `area`, `floorHeight`, `maxFloors`, colour, image, plus optional **geometry** (outline polygon, internal walls, rooms, scale, dimension status) stored separately in `floor_plan_geometry`. Without geometry a template is a plain rectangle `width × length`. Built-in templates: [`TemplateSeeder.java:34`](../backend/src/main/java/com/college/building/template/TemplateSeeder.java#L34) (`DEFAULTS`: 2 BHK 9×9, 3 BHK 11×9, 4 BHK 13×9, each with rooms and walls, `extractionStatus="BUILT_IN"`), system keys `default-2bhk|3bhk|4bhk`.
3. **Template → geometry.** `templateOutline` ([`layout.js:65`](../frontend/src/planner/layout.js#L65)) returns the stored outline when it exists and `geometryIssues` finds nothing wrong, otherwise **a rectangle `width × length`**; `templateWalls`/`templateRooms` return `[]` for invalid geometry. When geometry *exists but is invalid*, `buildLayout` marks the unit `invalid`, 2D draws it red, 3D draws a translucent red box and validation reports an error (`BAD_GEOMETRY`), so a broken template is never silently turned into a convincing box.
4. **Template → building (association).** A building stores `distribution` entries `{templateId, percentage, snapshot}`. `effectiveTemplate` ([`layout.js:17`](../frontend/src/planner/layout.js#L17)) resolves each entry from its **snapshot** (the template as it was when placed); it only falls back to the live template when there is no snapshot. `isTemplateStale` ([L52](../frontend/src/planner/layout.js#L52)) compares revisions and `validateAll` reports `STALE_TEMPLATE`; the user presses *Update building* (`updateSnapshot`, [`SiteEditor.jsx:341`](../frontend/src/pages/SiteEditor.jsx#L341)) to adopt the new geometry. The server builds a snapshot itself when a client sends none ([`BuildingService.toBuilding`](../backend/src/main/java/com/college/building/building/BuildingService.java#L93)) and sanitises client snapshots (`TemplateService.sanitise` [L184](../backend/src/main/java/com/college/building/template/TemplateService.java#L184)).
5. **Fallbacks.** A distribution entry with neither snapshot nor live template cannot be drawn: on load it is dropped and a toast says so (`load` in `SiteEditor`). `unitTemplates` ([`layout.js:80`](../frontend/src/planner/layout.js#L80)) uses the first resolvable template for every apartment when all percentages are 0.
6. **Mix.** [`mix.js`](../frontend/src/planner/mix.js) defines the rules: percentages are whole numbers 0-100, the share of apartments *on each floor*; with exactly two templates editing one sets the other to `100 - value`; otherwise only the edited one changes. `unitTemplates` splits `unitsPerFloor` by **largest remainder**. UI: [`MixEditor.jsx`](../frontend/src/components/planner/MixEditor.jsx) (change / remove / add), chooser [`TemplateChooserDialog.jsx`](../frontend/src/components/planner/TemplateChooserDialog.jsx) (search, categories, "New template").
7. **Library UI.** [`Templates.jsx`](../frontend/src/pages/Templates.jsx), [`TemplateBrowser.jsx`](../frontend/src/components/templates/TemplateBrowser.jsx), [`useTemplateSearch.js`](../frontend/src/hooks/useTemplateSearch.js) (debounced server-side search, paging, optional accumulation), [`TemplateDetailDialog.jsx`](../frontend/src/components/templates/TemplateDetailDialog.jsx).
8. **Backend.** [`TemplateController.java`](../backend/src/main/java/com/college/building/template/TemplateController.java) / [`TemplateService.java`](../backend/src/main/java/com/college/building/template/TemplateService.java): visibility = shared (`owner is null`) or own; edit requires the owner. **Delete** ([L119](../backend/src/main/java/com/college/building/template/TemplateService.java#L119)): owner only, never built-in/shared (403), and refused with **409** while any saved building uses it (`TemplateUsage` names the project and buildings). **Archive/restore** ([L133](../backend/src/main/java/com/college/building/template/TemplateService.java#L133)) hides a template from the library and pickers (`archived` flag) without touching buildings; `GET /api/templates/by-ids` still returns archived templates so existing projects load. The UI offers Delete only when `deletable`, Archive only when in use (`usageCount > 0`).
9. **Start-up tasks** (`CommandLineRunner`, in order): `TemplateImageMigrator` (@Order 1, moves legacy data-URL images into file storage), `TemplateSeeder` (@Order 2, idempotent, adopts an older same-name shared template instead of duplicating), `DistributionSnapshotMigrator` (@Order 3, gives old buildings a snapshot).
10. **Status.** Implemented. `Template.previewImage` exists as a column but is **not used** by any API (found by search). Templates are apartment units only: there is no stored "floor template", corridor or lift template ([section 4G](#g-floor-and-tower-management)).

### D. 2D floor-plan editor (template review workspace)

The *site plan* editor is feature B; this section is the **floor-plan** editor used inside the template wizard.

1. **What it does.** Edit the detected or traced geometry of one apartment over the picture: outline corners, internal walls, rooms (types, names, noted sizes), real width/length (calibration), undo/redo.
2. **How it works.** Everything is in **image pixels** while editing; the real size comes from a scale (metres per pixel) that starts as an *estimate* (longest side = 10 m, `estimateScale` [`floorplan.js:192`](../frontend/src/planner/floorplan.js#L192)) and becomes *confirmed* when the user types the real width or length (`scaleFromDimension` [L199](../frontend/src/planner/floorplan.js#L199)). `toMeterGeometry` ([L25](../frontend/src/planner/floorplan.js#L25)) converts to metres with the bounding box moved to (0,0) and remembers `originPx`; `toPixelGeometry` ([L38](../frontend/src/planner/floorplan.js#L38)) converts back when reopening a saved template.
3. **Tools** ([`ReviewWorkspace.jsx:37`](../frontend/src/components/floorplan/ReviewWorkspace.jsx#L37)): Select, Draw wall, Edit boundary (drag corners, add a corner by dragging an edge dot, double-click deletes), Draw room, Retrace outline, Delete, Undo/Redo, zoom +/-/fit. Endpoint snapping `snapTo` [L101](../frontend/src/components/floorplan/ReviewWorkspace.jsx#L101) (corner, wall end, edge, wall within 9 screen px); walls constrain to horizontal/vertical within 3° or with Shift. Navigation is shared with the site plan: wheel = zoom at the pointer, **right/middle-drag = pan**, there is no Pan tool ([`ImageCanvas.jsx`](../frontend/src/components/floorplan/ImageCanvas.jsx) + [`useViewport.js`](../frontend/src/hooks/useViewport.js)).
4. **Rooms follow the walls.** `detectRooms` ([`rooms.js:65`](../frontend/src/planner/rooms.js#L65)) rebuilds rooms from outline + walls; the review calls `refreshRooms` ([L190](../frontend/src/planner/rooms.js#L190)) 250 ms after the last edit (names/types/notes are carried over by position via `carryOverRoomMeta` [L176](../frontend/src/planner/rooms.js#L176)); rooms drawn by hand (`manual: true`) are only refreshed on request. `draft.roomsSig` records which wall geometry the rooms were built from (`geometrySignature` [L57](../frontend/src/planner/rooms.js#L57)).
5. **Labels.** Names are drawn at the room centroid, sized to the room and hidden while too small to read (< 6 px); there is no on-off toggle.
6. **Problems and fixes.** `outlineIssues` ([`floorplan.js:51`](../frontend/src/planner/floorplan.js#L51): fewer than 3 corners, duplicate points, self-crossing, < 2 m, > 200 m, area < 4 m²), `wallIssues` ([L95](../frontend/src/planner/floorplan.js#L95): zero-length, duplicate, **open ends**), `roomIssues` ([`rooms.js:208`](../frontend/src/planner/rooms.js#L208): outside the outline, self-crossing, < 0.3 m², overlap). The *Problems* card exists only while something is wrong, each item with a fix button (`tidy.*` [L287](../frontend/src/components/floorplan/ReviewWorkspace.jsx#L287): remove duplicates, close gaps via `snapWalls`, clean walls, straighten outline via `rectilinearize`, refresh rooms). Outline problems block *Next*; open wall ends are warnings.
7. **Undo/redo.** Local `{past, present, future}` history, exported to the wizard via `historyRef` so it survives Back/Next (resumed only when the geometry signature still matches).
8. **Confirmation preview.** [`PlanPreview.jsx`](../frontend/src/components/floorplan/PlanPreview.jsx) draws exactly the geometry that will be saved (colours by room type, names, outline, walls, circled open wall ends, zoom/pan) next to the 3D preview ([`UnitPreview3D.jsx`](../frontend/src/three/UnitPreview3D.jsx)).
9. **Save.** `TemplateWizard.save` ([L380](../frontend/src/components/templates/TemplateWizard.jsx#L380)) builds the metre geometry, `POST/PUT /api/templates`, then reads the template back and `compareSaved` ([`templateVerify.js:28`](../frontend/src/planner/templateVerify.js#L28)) reports any difference between confirmed and stored geometry.
10. **Status.** Implemented. Keyboard-only editing of corners is not available (pointer based). Entered room sizes are **notes**: they never move a wall (stored as `enteredWidth/enteredLength`).

### E. Image-based floor-plan detection and tracing

Implemented as **classical image processing in the browser** ([`extraction.js`](../frontend/src/planner/extraction.js)); there is **no AI model and no external API** for the footprint. Room names optionally use OCR (below).

```mermaid
flowchart TD
  A["Upload (ImageUpload.jsx)<br/>validateImageFile: PNG/JPEG/WebP, 8 MB"] --> B["uploadFloorPlan -> POST /api/files/floor-plans<br/>server checks magic bytes, stores UUID.ext"]
  A --> C["prepareWorkImage: fetch blob, normalizeImage<br/>canvas copy, longest side at most 1400 px"]
  C --> D["extractFloorPlan(imageData)"]
  D --> D1["inkMask: gray + Otsu, invert if mostly dark"]
  D1 --> D2["closeMask radius 0.4% to 7% of the short side<br/>enclosedRegion flood fill from the border<br/>largestComponent"]
  D2 --> D3["traceBoundary Moore tracing<br/>simplifyClosed Douglas-Peucker<br/>rectilinearize"]
  D3 --> D4["findRuns long thin ink runs<br/>clipToInterior, mergeWalls, snapWalls"]
  D4 --> D5["confidence + warnings: good / low / failed"]
  D5 --> E["draft with outline and walls in pixels"]
  E --> F["Review workspace: user edits, rooms auto-refresh"]
  F --> G["toMeterGeometry -> save"]
```

1. **Upload.** [`ImageUpload.jsx`](../frontend/src/components/templates/ImageUpload.jsx), [`utils/images.js`](../frontend/src/utils/images.js) (`validateImageFile` L5, `normalizeImage` L27: a copy scaled so the longest side ≤ 1400 px on a white canvas; the **original upload is stored untouched**). Server side [`StorageService.store`](../backend/src/main/java/com/college/building/storage/StorageService.java#L49) accepts only real PNG/JPEG/WebP (magic bytes), ≤ 8 MB, key = random UUID + extension.
2. **Detection** ([`extractFloorPlan` L425](../frontend/src/planner/extraction.js#L425)). Steps: (1) `inkMask`: luminance, Otsu threshold, invert when more than half the pixels are "ink" ([L54](../frontend/src/planner/extraction.js#L54)); fail if ink < 0.2 % of the image. (2) Footprint: try closing radii of 0.4 %, 1.2 %, 2.5 %, 4.5 %, 7 % of the shorter side (`closeMask` = dilate then erode using prefix-sum sliding windows), flood-fill the outside from the border (`enclosedRegion`), keep the largest component; accept when it covers 4-97 % of the image **and** has a real interior (`region.size > 1.6 × ink inside`). (3) Outline: `traceBoundary` (Moore neighbour), `simplifyClosed` (Douglas-Peucker, ε = max(2, 1.2 % of the short side)), `rectilinearize` (rebuilds an axis-aligned polygon if ≥ 85 % of the edge length is within tolerance of horizontal/vertical). (4) Internal walls: `findRuns` scans rows and columns for long thin ink runs (min length 5 % of the short side, thickness ≤ 3 %, aspect ≥ 6), `clipToInterior` keeps parts inside the outline and away from the outer wall, `mergeWalls` joins collinear nearly-touching segments, `snapWalls` stretches ends back to the outer wall. (5) Confidence = 0.35 + 0.2 (4-24 corners) + 0.15 (rectilinear) + 0.15 (small closing radius) + 0.1 (walls found) − 0.15 (fills < 35 % of its box); ≥ 0.65 "good", ≥ 0.4 "low", else "failed". Warnings explain each shortfall.
3. **Draft semantics.** `TemplateWizard` marks the mode **"Detect footprint from image"** as preselected and runs it when the user reaches the step with a new picture ([`goNext`](../frontend/src/components/templates/TemplateWizard.jsx#L333)); `requestDetect` ([L209](../frontend/src/components/templates/TemplateWizard.jsx#L209)) opens a confirmation instead of re-running when the draft contains user work (`hasUserGeometry` [L135](../frontend/src/components/templates/TemplateWizard.jsx#L135): a detection that was edited, any named/typed room, any manual or loaded geometry). "Trace / edit manually" keeps the current draft (`startManual` L233); a new picture keeps user geometry and shows a notice (`newPicture` L163).
4. **Manual tracing.** Always available: click corners in the review workspace (`trace` tool), or "Use a simple rectangle".
5. **OCR (optional, room names).** [`ocr.js`](../frontend/src/planner/ocr.js): `recognizeLines` ([L172](../frontend/src/planner/ocr.js#L172)) lazily imports `tesseract.js`, starts a worker from `public/ocr` (no CDN), sets sparse-text mode, and reads a copy of the picture from which **long straight lines are erased** (`withoutLongLines` L129, so walls do not swallow letters). `matchNamesToRooms` ([L60](../frontend/src/planner/ocr.js#L60)) keeps words with confidence ≥ 55, drops measurements/noise/title words (`cleanLine` L44), assigns each line to the smallest room polygon containing its centre, joins stacked lines, and guesses the room type from keywords (`guessRoomType` L30). `applyNameSuggestions` ([L98](../frontend/src/planner/ocr.js#L98)) only fills rooms that have **no name and no type**, marking them `nameSource: "image"` ("from picture"); the user can change them. Nothing is invented: no match ⇒ no label.
6. **Persistence.** Only the confirmed geometry (outline, walls, rooms in metres, scale, calibration origin, extraction status, confidence, dimension status) is stored; the draft/detection result itself is not. The picture is kept as the template's reference image.
7. **Limitations** (also stated by the UI): clean dark-on-light plans work best; large gaps in the outer wall fail ("Could not find a closed outer boundary"); diagonal or curved walls are not extracted as walls; doors/windows are not modelled; OCR reads English printed text only and is sensitive to lettering touching walls. **Needs verification** on arbitrary real-world plans: only synthetic L-shaped test images are covered by automated tests ([`extraction.test.js`](../frontend/src/planner/extraction.test.js), [`e2e/`](../frontend/e2e)).

### F. 3D building visualization

1. **Library and scene.** `@react-three/fiber` `<Canvas>` in [`SiteScene.jsx`](../frontend/src/three/SiteScene.jsx): perspective camera (fov 50) placed diagonally above the site centre, an ambient light (0.7) and one directional light (0.9), `OrbitControls` (left = orbit, right = pan, wheel = zoom to cursor, damping, `maxPolarAngle` just under 90°, min/max distance). The scene is **lazy-loaded** (`lazy(() => import("../three/SiteScene.jsx"))` in `SiteEditor`) so three.js is downloaded only when 3D is opened.
2. **Same data as 2D.** 2D and 3D both render from the planner state `{site, buildings, elements, templateById}`; both call `buildLayout(building, templateById)`; there is no separate 3D data model. After any edit React re-renders; `BuildingModel` memoises the layout (`useMemo` on `[building, templateById]`).
3. **Building geometry** ([`BuildingModel.jsx`](../frontend/src/three/BuildingModel.jsx)). For each apartment `unit`: `extrudeOutline(unit.polygon, floorHeight - SLAB)` ([`footprint.js:15`](../frontend/src/three/footprint.js#L15), `THREE.ExtrudeGeometry` from the same polygon as 2D, rotated so the shape's y becomes ground z); a thin slab band (`SLAB = 0.14 m`, outline enlarged by 0.2 m) at every storey; floor *k* is placed at `y = k × floorHeight`; internal walls are line segments on each storey (`wallLines`) plus a merged geometry of low raised boxes on the roof (`roofWalls`, 0.45 m high); labelled rooms are tinted flat meshes on the roof (`RoomTint`, `flatOutline`). The shared corridor is a 0.3 m slab per storey; lift (+3 m above the roof), stairs (+2.2 m), service block and lobby come from `layout.lift/stairs/service/lobby`. Floors/height: `building.floors`, `building.floorHeight`, total = product (shown in the inspector). Invalid geometry renders as a translucent red box.
4. **Elements** ([`ElementModel.jsx`](../frontend/src/three/ElementModel.jsx)): parking = 0.25 m slab with bay lines; basement = translucent block below `y = 0` (depth = levels × level height) plus a tinted footprint on the ground.
5. **Selection and editing in 3D** ([`SiteScene.jsx`](../frontend/src/three/SiteScene.jsx)): models call `onItemDown(event, item)`; `SceneRuntime.begin` ([L137](../frontend/src/three/SiteScene.jsx#L137)) selects, finds the picked **part** from `event.intersections` (meshes carry `userData.part`, e.g. `unit:0`, `lift:0`), supports **Shift+click = pick a floor** (`floor = floor(hitY / floorHeight)`), then starts a drag: `pointerToGround` ([L112](../frontend/src/three/SiteScene.jsx#L112)) unprojects the pointer to a ray and intersects the plane `y = 0`; new position = hit − grab offset, rounded when Snap is on. While dragging, `controls.enabled = false` (restored on pointer up/cancel/Esc); Esc calls `onCancelGesture` (= undo). Right-drag is left to OrbitControls for panning; a clamp in the controls' `change` event keeps the target within the site ± 25 %. Keyboard (scene focused): arrows, `[` `]`, Delete, Ctrl+D, Esc. A toolbar over the scene offers rotate / properties / duplicate / delete; a bottom message shows the selected object's first problem with its fix.
6. **Hit targets.** Meshes without `raycast` overrides are pickable; line overlays, the underground basement block and floor/selection outlines have `raycast={() => null}` so they never block clicks. Selection is shown by a blue outline box (`name="selection-outline"`), an orange floor outline + "Floor n" tag, and a blue tint on the selected part.
7. **Rooms in 3D.** Room names are drawn with drei `<Html>` labels on the roof of the **selected** building and in the template-confirm preview ([`UnitPreview3D.jsx`](../frontend/src/three/UnitPreview3D.jsx)).
8. **Performance and cleanup.** Geometries are created in `useMemo` and `dispose()`d in effects (`Unit`, `BuildingModel`, `RoomTint`). Each storey of each apartment is its own mesh (no instancing/merging across floors), so very tall towers with many apartments create many draw calls; there is no level-of-detail logic. **Needs verification** for large projects (no benchmark exists). A dev-only hook exposes the three.js state as `window.__r3f` for tests (`DevHook`, only when `import.meta.env.DEV`).
9. **Status.** Implemented. There is no on-canvas rotation handle in 3D (rotation by toolbar, keys, inspector).

### G. Floor and tower management

1. **Model.** A tower is one `Building` record: `floors` (1-100), `floorHeight` (1-20 m), `unitsPerFloor` (1-30) and the mix. **All floors are identical**: there is no per-floor data, per-floor template or per-floor property in the code, database or UI. A floor in the UI is just an index (`0 … floors-1`, "Floor 1" = ground).
2. **Adding/removing floors.** Edit the *Floors* field in [`BuildingInspector.jsx`](../frontend/src/components/planner/BuildingInspector.jsx) → `updateItem(id, {floors})`; floors stack at `y = index × floorHeight` in 3D.
3. **Floor selection.** A *view* concept only: `sel = {id, floor, part}` in `SiteEditor` (`select` [L97](../frontend/src/pages/SiteEditor.jsx#L97)). Select a floor in the tree ([`SiteTree.jsx`](../frontend/src/components/planner/SiteTree.jsx), floors listed top-down), with the inspector's floor picker, or Shift+click in 3D. Effects: 3D highlights that storey, 2D shows a "Floor n of N" badge, the inspector shows the elevation range. It does not change data.
4. **Circulation per floor.** The same layout repeats on every floor; see [`buildLayout`](../frontend/src/planner/layout.js#L113): one shared corridor with apartments on both sides and a lift + stairs core in the middle (lobby where the corridor meets the core, service area behind); with one apartment per floor only the core stands beside it. Parts are `units`, `corridors`, `core`, `lift`, `stairs`, `lobby`, `service`. They are selectable in 2D/3D and described in the inspector (`describePart`). **Limitation:** corridor/lift are generated with fixed sizes (`CORRIDOR = 3 m`, `CORE_WIDTH = 6 m`, `CORE_MIN_DEPTH = 6 m`) and are not stored or editable; irregular outlines are placed by their bounding-box slot.
5. **Status.** Implemented as described; per-floor templates or floor-specific editing are **not found**.

### H. User interface and navigation

* **Shell** ([`AppShell.jsx:70`](../frontend/src/components/AppShell.jsx#L70)): collapsible sidebar (icon rail; slide-over drawer under 900 px; preference in `localStorage` key `bp.sidebar.collapsed`, the only `localStorage` use), a top bar with the account menu on normal pages; the planner (`fill` mode) has **no top bar**, its toolbar carries `AccountMenu` and the mobile `ShellMenuButton`.
* **Planner layout** ([`SiteEditor.jsx`](../frontend/src/pages/SiteEditor.jsx)): one toolbar row ([`EditorToolbar.jsx`](../frontend/src/components/planner/EditorToolbar.jsx): back, project name, undo/redo, 2D/3D, zoom −/+/fit, Snap, 15°, save status + Save, account); left **site tree** ([`SiteTree.jsx`](../frontend/src/components/planner/SiteTree.jsx): Site → Buildings / parking / basements → Floors, ARIA tree, arrow keys, Expand/Collapse all; expansion kept in `SiteEditor`); centre canvas; right panel = [`PlacementPalette`](../frontend/src/components/planner/PlacementPalette.jsx) + inspector ([`BuildingInspector`](../frontend/src/components/planner/BuildingInspector.jsx) / [`ElementInspector`](../frontend/src/components/planner/ElementInspector.jsx) / [`SiteInspector`](../frontend/src/components/planner/SiteInspector.jsx)); thin [`StatusBar`](../frontend/src/components/planner/StatusBar.jsx). Both side panels collapse to a rail.
* **Selection sync.** One `sel` state feeds the tree, both canvases and the inspector. `revealRequest` (set when selecting from the tree) makes `Canvas2D` pan / `SceneRuntime` move the target so an off-screen object comes into view.
* **Pan/zoom** ([`useViewport.js:17`](../frontend/src/hooks/useViewport.js#L17)): view = `{cx, cy, k}` (centre, pixels per world unit); wheel → `zoomBy(exp(-delta × 0.0016))` anchored at the pointer; changes glide with exponential smoothing in `requestAnimationFrame` (`glide` L59, log-space for zoom); right/middle drag pans (`panPixels` L169); two-finger pinch zooms; limits `minZoom…maxZoom` relative to the fitted view; the centre is clamped to the drawing's bounds; native non-passive `wheel`/`contextmenu` handlers stop page scrolling. Canvases are `overflow: hidden`; side panels scroll only when needed (slim scrollbars).
* **Interaction summary.** Left = select/drag objects; right-drag = pan; wheel = zoom; Shift/Ctrl = rotation snaps; arrows move, `[` `]` rotate, Delete removes, Ctrl+D duplicates, Esc cancels a drag or clears the selection; Ctrl+Z / Ctrl+Y undo/redo; Ctrl+S saves.
* **Feedback.** Toasts ([`Toast.jsx`](../frontend/src/ui/Toast.jsx)), dialogs with focus trap and Escape ([`Dialog.jsx:16`](../frontend/src/ui/Dialog.jsx#L16)), skeleton loaders, error notices, tooltips for icon-only buttons. No status text appears when everything is fine (see J).
* **Responsive.** CSS breakpoints exist at 1099 / 899 / 799 px in [`planner.css`](../frontend/src/styles/planner.css) / [`layout.css`](../frontend/src/styles/layout.css) and an e2e spec exercises the phone-width drawer. Full mobile editing of the planner is **Needs verification**.

### I. Authentication and user accounts

1. **What it does.** Sign up, log in/out, profile name, change password, forgot/reset password, protected routes. No roles.
2. **Server.** [`AuthController.java`](../backend/src/main/java/com/college/building/auth/AuthController.java) (`/api/auth/*`), [`AuthService`](../backend/src/main/java/com/college/building/auth/AuthService.java) (BCrypt; login of an unknown e-mail still hashes a dummy value so timing is equal), [`SessionService`](../backend/src/main/java/com/college/building/auth/SessionService.java) (`create` L70, `resolve` L86, `csrfTokenFor` L142, hourly `purgeExpired` L164), [`SessionCookies`](../backend/src/main/java/com/college/building/auth/SessionCookies.java), [`SessionAuthFilter`](../backend/src/main/java/com/college/building/config/SessionAuthFilter.java#L31), [`CsrfOriginFilter`](../backend/src/main/java/com/college/building/config/CsrfOriginFilter.java#L39), [`SecurityConfig`](../backend/src/main/java/com/college/building/config/SecurityConfig.java#L54), [`CurrentUser`](../backend/src/main/java/com/college/building/auth/CurrentUser.java), [`PasswordResetService`](../backend/src/main/java/com/college/building/auth/PasswordResetService.java) + [`ResetMailer`](../backend/src/main/java/com/college/building/auth/ResetMailer.java).
3. **Mechanism.** The browser holds one cookie (`BP_SESSION`: random 256-bit value, HttpOnly, SameSite=Lax, Path=/api, Secure in the prod profile). The DB (`user_sessions`) holds only its **SHA-256 hash**, `createdAt`, `lastSeenAt`, `rotatedAt`, `expiresAt`, and the previous hash (60 s grace after rotation). Idle timeout 480 min / absolute 7 days (dev; prod 120 min / 3 days), rotation after 15 min. Login always creates a new session (anti-fixation). Changing a password invalidates all sessions and starts a fresh one; reset-password invalidates all sessions.
4. **CSRF.** Safe methods pass. For others `CsrfOriginFilter` requires the `Origin` (or `Referer`) to equal `app.cors.allowed-origin` and, for authenticated requests outside the login/signup/logout/forgot/reset paths, an `X-CSRF-Token` header equal to an HMAC-SHA256 of the session id (constant-time compare). The token is returned by `/api/auth/me`, login and signup and kept **in memory only** in the frontend (`setCsrfToken` in `api.js`). The Axios response interceptor refetches it once on `CSRF_INVALID`.
5. **Frontend.** [`AuthContext.jsx`](../frontend/src/context/AuthContext.jsx) (`status`: loading | authed | anon; calls `/auth/me` on load; the `onUnauthorized` handler marks the session expired), [`ProtectedRoute.jsx`](../frontend/src/components/ProtectedRoute.jsx) (redirect to `/login`, remembering the location; `PublicOnlyRoute` redirects logged-in users to the dashboard), pages `Login/Signup/ForgotPassword/ResetPassword/Settings`.
6. **Reset e-mail.** Link `<allowed-origin>/reset-password?token=…`, valid 30 minutes, one-time (`usedAt`), only the hash stored. With `BREVO_API_KEY` set it is e-mailed through Brevo's web API, with `spring.mail.host` through that mail server; otherwise written to `<app.storage.dir>/dev-outbox/` (never logged).
7. **Authorization.** Per-user scoping is done in services (`findProjectOwnedByUser`, `visibleOrThrow`, `manageableOrThrow`), answering 404 for other users' data. `GET /api/files/**` is public by design (capability URL, see [section 12](#12-security-performance-and-limitations)).
8. **Status.** Implemented. Rate limiting / lockout: **not found**. E-mail through a real SMTP server: **Needs verification** (the file fallback and the request to Brevo are covered by tests).

### J. Validation and error handling

| Layer | What | Where |
|---|---|---|
| Placement (client) | outside the site (error), overlap with a tower or parking (error), closer than `MIN_GAP = 3 m` (warning), floors above the templates' `maxFloors` (error), apartment mix ≠ 100 % (error), broken template geometry (error), template with image but no confirmed footprint (warning), edited template not yet adopted (warning), parking overlapping parking and basement overlapping basement (error), basement with no tower above (info) | [`validateAll`](../frontend/src/planner/validation.js#L49) returns `{[id]: [{level, code, text, fix}]}`; `statusOf` L151 → ok / warn / error |
| Geometry (client) | outline, wall and room checks in the wizard | [`floorplan.js`](../frontend/src/planner/floorplan.js), [`rooms.js`](../frontend/src/planner/rooms.js) |
| Request shape (server) | ranges and sizes on every request record | e.g. [`SaveLayoutRequest`](../backend/src/main/java/com/college/building/building/SaveLayoutRequest.java), [`TemplateRequest`](../backend/src/main/java/com/college/building/template/TemplateRequest.java) |
| Geometry (server) | ≥ 3 outline points, finite coordinates (\|v\| ≤ 2000), size 2-200 m, no duplicate points (< 5 cm), no self-intersection, area ≥ 4 m², walls ≥ 10 cm and de-duplicated, rooms need a polygon and a known type; area/width/length recomputed by the server | [`GeometryRules.normalise` L26](../backend/src/main/java/com/college/building/template/GeometryRules.java#L26) |
| Mix (server) | no repeated template, total exactly 100 | [`BuildingService.validateMix` L78](../backend/src/main/java/com/college/building/building/BuildingService.java#L78) |

**Messages.** Every problem names the object and gives a fix (`text` + `fix`), is shown as text + icon (never colour alone) in the inspector, on the canvas (selected item), in the site "Problems" list and a status-bar button, and nowhere when the design is clean. Saving with placement errors is allowed after confirmation (the server does not check placement).

**Server errors.** [`GlobalExceptionHandler`](../backend/src/main/java/com/college/building/exception/GlobalExceptionHandler.java#L19) maps: not found 404, forbidden 403, e-mail exists 409, bad credentials 401, validation 400 (first field message), malformed JSON 400, too large 413, `IllegalStateException` 409, `IllegalArgumentException` 400, anything else 500 with a generic message (stack trace only in the server log). Body: `{code, message}`. The frontend turns responses into messages with `errorMessage` ([`api.js:58`](../frontend/src/services/api.js#L58)).

### K. Other discovered features

* **Dashboard totals and filters** (`Dashboard.jsx`): project count, total buildings and floors, search, sort, an honest "Not updated yet" for null timestamps.
* **Settings** (`Settings.jsx`): change display name, change password (current + new, 8-128 characters).
* **Template wizard** (five steps: Details → Upload image → Detect / trace → Review & rooms → Confirm & save): blocking modal, Back/Next keep all input, closing after typing asks before discarding, the "simple rectangle" path skips the review.
* **Archive filter and usage explanation** for templates ([`TemplateDetailDialog.jsx`](../frontend/src/components/templates/TemplateDetailDialog.jsx)).
* **Duplicate / delete** items in the planner (toolbar, Ctrl+D, Delete); delete asks first and is undoable until save.
* **Parking bay estimate** `parkingBays` = floor(area / 27 m²) and basement depth `levels × levelHeight` ([`elements.js`](../frontend/src/planner/elements.js)).
* **Dev outbox** and the **template / seed / snapshot migrations** at start-up (see C.9).
* **Not found:** export/import, sharing, comments, project version history, collaboration, undo history persisted across reloads, user roles.

---

## 5. Important code files and function reference

### File reference

| File path | Main responsibility | Important symbols | Called by / used by | Feature |
|---|---|---|---|---|
| [`frontend/src/App.jsx`](../frontend/src/App.jsx) | route table, providers | `routes` L28, `router` L75 | `main.jsx` | all |
| [`frontend/src/pages/SiteEditor.jsx`](../frontend/src/pages/SiteEditor.jsx) | planner page: owns the layout state, history, selection, save | `SiteEditor` L34, `change` L164, `select` L97, `updateItem` L201, `addPayload` L276, `performSave` L360 | route `/project/:id/site` | A, B, G, H |
| [`frontend/src/components/planner/Canvas2D.jsx`](../frontend/src/components/planner/Canvas2D.jsx) | 2D site plan (SVG) | `Canvas2D` L53, `handleItemDown` L124, `handleMove` L152, `circulation` L303 | `SiteEditor` | B, H |
| [`frontend/src/three/SiteScene.jsx`](../frontend/src/three/SiteScene.jsx) | 3D scene, picking, dragging, camera API | `SceneRuntime` L32, `begin` L137, `SiteScene` L214 | `SiteEditor` (lazy) | F |
| [`frontend/src/three/BuildingModel.jsx`](../frontend/src/three/BuildingModel.jsx) | one building as meshes | `BuildingModel` L148, `Unit` L73, `roofWalls` L36 | `SiteScene` | F |
| [`frontend/src/planner/layout.js`](../frontend/src/planner/layout.js) | template → apartment polygons, corridor, core | `buildLayout` L113, `effectiveTemplate` L17, `unitTemplates` L80, `makeSnapshot` L37 | 2D, 3D, validation, inspector | B, C, G |
| [`frontend/src/planner/validation.js`](../frontend/src/planner/validation.js) | placement rules | `validateAll` L49, `footprintPieces` L11, `statusOf` L151 | `SiteEditor` | J |
| [`frontend/src/planner/geometry.js`](../frontend/src/planner/geometry.js) | polygon maths | `transformPolygon` L22, `triangulate` L86, `piecesOverlap` L160, `pointInPolygon` L61, `polygonDistance` L198 | everywhere | 8 |
| [`frontend/src/planner/extraction.js`](../frontend/src/planner/extraction.js) | image → outline + walls | `extractFloorPlan` L425, `inkMask` L54, `traceBoundary` L169, `rectilinearize` L260, `findRuns` L307 | `TemplateWizard.runDetect` | E |
| [`frontend/src/planner/rooms.js`](../frontend/src/planner/rooms.js) | rooms from walls, room metadata, issues | `detectRooms` L65, `refreshRooms` L190, `roomIssues` L208, `roomsToMeters` L239 | `ReviewWorkspace`, `TemplateWizard` | D |
| [`frontend/src/planner/floorplan.js`](../frontend/src/planner/floorplan.js) | pixels ↔ metres, outline/wall issues, fixes | `toMeterGeometry` L25, `outlineIssues` L51, `wallIssues` L95, `snapWalls` L140 | wizard | D |
| [`frontend/src/planner/ocr.js`](../frontend/src/planner/ocr.js) | OCR + name matching | `recognizeLines` L172, `matchNamesToRooms` L60 | `ReviewWorkspace.readNames` | E |
| [`frontend/src/planner/mix.js`](../frontend/src/planner/mix.js) | mix rules | `setPercentage` L42, `mixStatus` L20, `replaceTemplate` L57 | `MixEditor`, validation | C |
| [`frontend/src/planner/templateVerify.js`](../frontend/src/planner/templateVerify.js) | save-and-compare | `compareSaved` L28 | `TemplateWizard.save` | D |
| [`frontend/src/hooks/useViewport.js`](../frontend/src/hooks/useViewport.js) | pan / zoom / fit | `useViewport` L17 | `Canvas2D`, `ImageCanvas`, `PlanPreview` | H |
| [`frontend/src/components/templates/TemplateWizard.jsx`](../frontend/src/components/templates/TemplateWizard.jsx) | five-step template wizard | `TemplateWizard` L55, `runDetect` L214, `goNext` L333, `save` L380 | `Templates`, `TemplateChooserDialog` | C, D, E |
| [`frontend/src/components/floorplan/ReviewWorkspace.jsx`](../frontend/src/components/floorplan/ReviewWorkspace.jsx) | floor-plan editor | `ReviewWorkspace` L37, `readNames` L321 | wizard step 4 | D |
| [`frontend/src/services/api.js`](../frontend/src/services/api.js) | Axios instance, CSRF, 401 | `setCsrfToken` L11, interceptors L33, `errorMessage` L58 | all services | I, J |
| [`backend/.../building/BuildingService.java`](../backend/src/main/java/com/college/building/building/BuildingService.java) | save a whole layout | `saveLayout` L31, `validateMix` L78, `toBuilding` L93 | `BuildingController` | A |
| [`backend/.../template/TemplateService.java`](../backend/src/main/java/com/college/building/template/TemplateService.java) | template CRUD, snapshots, archive/delete rules | `search` L51, `delete` L119, `archive` L133, `save` L222, `sanitise` L184 | `TemplateController`, `BuildingService` | C |
| [`backend/.../template/GeometryRules.java`](../backend/src/main/java/com/college/building/template/GeometryRules.java) | server geometry validation | `normalise` L26, `selfIntersects` L148 | `TemplateService` | J |
| [`backend/.../config/SecurityConfig.java`](../backend/src/main/java/com/college/building/config/SecurityConfig.java) | filter chain, CORS, BCrypt | `securityFilterChain` L54 | Spring | I |
| [`backend/.../auth/SessionService.java`](../backend/src/main/java/com/college/building/auth/SessionService.java) | sessions + CSRF tokens | `resolve` L86, `create` L70 | filters, `AuthController` | I |
| [`backend/.../storage/StorageService.java`](../backend/src/main/java/com/college/building/storage/StorageService.java) | image storage | `store` L49, `load` L85 | `FileController`, `TemplateService` | E |

### Key functions in detail

| Function | Inputs → output | Main steps | Side effects / callers |
|---|---|---|---|
| `buildLayout(building, templateById)` — [`layout.js:113`](../frontend/src/planner/layout.js#L113) | building + template map → `{w, l, units[], corridors[], core, lift, stairs, lobby, service, circulation, pieces[]}` in metres, origin at the building centre, before rotation | `unitTemplates` splits apartments by mix → first ⌈n/2⌉ in row 0, the rest in row 1 → each row split into a left and right half around a core column of width 6 → apartments placed flush against the core, rows separated by a 3 m corridor → corridor segments, core parts and `pieces` built | pure; called by `Canvas2D`, `BuildingModel`, `validateAll`, `BuildingInspector` |
| `validateAll(buildings, site, templates, elements)` — [`validation.js:49`](../frontend/src/planner/validation.js#L49) | layout → messages per id | footprint pieces → site containment → pairwise bounding-box pre-check → exact overlap / distance → floors, geometry, stale, mix; elements likewise | pure; memoised in `SiteEditor` (`validation`) |
| `piecesOverlap(a, b)` — [`geometry.js:160`](../frontend/src/planner/geometry.js#L160) | two `{poly}` → boolean | bbox test → ear-clip each polygon (`triangulate`, cached on the piece) → separating-axis test on every triangle pair (`trianglesOverlap`) | touching edges do not count |
| `extractFloorPlan(imageData)` — [`extraction.js:425`](../frontend/src/planner/extraction.js#L425) | `{data,width,height}` → `{ok, confidence, rating, outline, walls, warnings}` (pixels) | see [E](#e-image-based-floor-plan-detection-and-tracing) | pure CPU work on the main thread; called by `runDetect` after a 40 ms delay so the progress bar can paint |
| `detectRooms({outline, walls})` — [`rooms.js:65`](../frontend/src/planner/rooms.js#L65) | geometry → `[{id, polygon}]` | see [8.8](#88-room-partitioning) (raster flood fill) | pure |
| `SceneRuntime.begin(event, item)` — [`SiteScene.jsx:137`](../frontend/src/three/SiteScene.jsx#L137) | R3F pointer event + item | left button only → select (+part/floor) → ground ray → window listeners for move/up/cancel/Esc → `onMove` with snapping | disables OrbitControls while dragging |
| `saveLayout(projectId, site, buildings, elements)` — [`projectService.js:54`](../frontend/src/services/projectService.js#L54) | planner state → promise of planner project | maps planner shape → request shape (`templateId` = first template of the mix) → `PUT` → maps the response back | used by `performSave`; ids change after save (the server re-creates rows) |
| `BuildingService.saveLayout` — [`BuildingService.java:31`](../backend/src/main/java/com/college/building/building/BuildingService.java#L31) | project id, request, user | ownership check → `validateMix` for every building → update site → clear & rebuild buildings (+ snapshots) and elements | one `@Transactional` write |
| `TemplateService.delete` — [`TemplateService.java:119`](../backend/src/main/java/com/college/building/template/TemplateService.java#L119) | id, user | `manageableOrThrow` → usage query + `buildings.existsByTemplateId` → 409 with message, else delete geometry then template | DB writes |

---

## 6. Data models and relationships

The same concept exists in several shapes. They are **not** identical:

| Concept | Frontend state | API (JSON) | Server entity | Notes |
|---|---|---|---|---|
| Project | `{name, site:{width,length}, buildings[], elements[]}` ([`projectService.js`](../frontend/src/services/projectService.js) `toPlannerProject`) | `ProjectDetailResponse` / `ProjectSummaryResponse` | [`Project`](../backend/src/main/java/com/college/building/project/Project.java) | server ids are numbers |
| Site | `site: {width, length}` | `siteWidth`, `siteLength` | [`Site`](../backend/src/main/java/com/college/building/project/Site.java) (1:1) | metres, 10-5000 on save |
| Building | `{id, name, x, y, z, rotation, floors, floorHeight, unitsPerFloor, distribution[]}` | `BuildingData` (request) / `BuildingResponse` | [`Building`](../backend/src/main/java/com/college/building/building/Building.java) (`positionX/Y/Z`, `rotationDeg`, legacy `rotation`, `numberOfFloors`, `template` = first mix entry) | new ids `new-N` exist only before save |
| Mix entry | `{templateId, percentage, snapshot}` | `DistributionData` / `Share` | [`TemplateDistribution`](../backend/src/main/java/com/college/building/building/TemplateDistribution.java) (`snapshotJson`) | snapshot = JSON of `TemplateSnapshot` |
| Site element | `{id:"el-…", type, name, x, z, rotation, width, length, levels?, levelHeight?}` | `ElementData` / `ElementResponse` | [`SiteElement`](../backend/src/main/java/com/college/building/project/SiteElement.java) | `PARKING` or `BASEMENT` |
| Template | template object incl. `geometry` | `TemplateRequest` / `TemplateResponse` | [`Template`](../backend/src/main/java/com/college/building/template/Template.java) + [`FloorPlanGeometry`](../backend/src/main/java/com/college/building/template/FloorPlanGeometry.java) | geometry kept in a separate table |
| Geometry | `{outline [[x,y]], walls [[x1,y1,x2,y2]], rooms [{id,name,type,polygon,enteredWidth,enteredLength,area,measuredWidth,measuredLength}], scaleMetersPerPixel, calibration:{originPx,…}, extractionStatus, dimensionsStatus, confidence}` | `GeometryDto` / `TemplateResponse.GeometryResponse` | `FloorPlanGeometry` (`outlineJson`, `wallsJson`, `roomsJson`, `calibrationJson` as text) | metres, origin = top-left of the outline's bounding box; the wizard works in pixels and converts |
| Floor, Wall, Room | **no standalone entities**: floors are an index; walls are 4-number arrays; rooms are JSON inside the geometry | | | |
| User / Session | `{id, name, email}` in `AuthContext` (+ CSRF token in memory) | `AuthResponse` | [`User`](../backend/src/main/java/com/college/building/user/User.java), [`UserSession`](../backend/src/main/java/com/college/building/auth/UserSession.java), [`PasswordResetToken`](../backend/src/main/java/com/college/building/auth/PasswordResetToken.java) | |

Template extras: `revision` (bumped on every update), `systemKey` (built-ins), `owner` (null = shared), `archived`, `imageKey` (uploaded file) or `floorPlanImage` (static path such as `/templates/2bhk.svg`), `previewImage` (unused). API-only fields on `TemplateResponse`: `editable`, `deletable`, `archivable`, `usageCount`.

### ER diagram (a relational database is used)

```mermaid
erDiagram
  USERS ||--o{ USER_SESSIONS : has
  USERS ||--o{ PASSWORD_RESET_TOKENS : requests
  USERS ||--o{ PROJECTS : owns
  USERS ||--o{ TEMPLATES : "owns (owner_id, null = shared)"
  PROJECTS ||--|| SITES : has
  PROJECTS ||--o{ BUILDINGS : contains
  PROJECTS ||--o{ SITE_ELEMENTS : contains
  BUILDINGS ||--o{ BUILDING_TEMPLATE_DISTRIBUTION : "mix entries"
  TEMPLATES ||--o{ BUILDING_TEMPLATE_DISTRIBUTION : "referenced by"
  TEMPLATES ||--o{ BUILDINGS : "first template"
  TEMPLATES ||--o| FLOOR_PLAN_GEOMETRY : "optional geometry"
  USERS {
    bigint id PK
    string email UK
    string password "BCrypt hash"
  }
  USER_SESSIONS {
    bigint id PK
    string token_hash "SHA-256"
    instant expires_at
  }
  PROJECTS {
    bigint id PK
    string name
    datetime updated_at
  }
  SITES {
    bigint id PK
    double width
    double length
  }
  BUILDINGS {
    bigint id PK
    double position_x
    double position_z
    double rotation_deg
    int number_of_floors
    double floor_height
    int units_per_floor
  }
  BUILDING_TEMPLATE_DISTRIBUTION {
    bigint id PK
    int percentage
    text snapshot_json
  }
  SITE_ELEMENTS {
    bigint id PK
    string type "PARKING or BASEMENT"
    double width
    double length
    int levels
  }
  TEMPLATES {
    bigint id PK
    string name
    string type
    double width
    double length
    int revision
    string system_key UK
    boolean archived
  }
  FLOOR_PLAN_GEOMETRY {
    bigint id PK
    text outline_json
    text walls_json
    text rooms_json
    string dimensions_status
  }
```

Tables are created/extended by Hibernate (`ddl-auto=update`); there are **no migration scripts** (no Flyway/Liquibase found). Every column added after the first release is nullable so populated tables upgrade safely.

**Serialization.** Geometry arrays are written as JSON text columns by `TemplateService.writeGeometry` and read by `toGeometryResponse`; rooms are normalised and their area/bounding box recomputed by `GeometryRules.normalise`. Building snapshots are `TemplateSnapshot` JSON in `snapshot_json`; an unreadable snapshot parses to `null` and the frontend falls back to the live template (`BuildingResponse.parse`). Dates are sent as UTC instants (`ProjectService.toInstant`), with `null` instead of 1970 for missing timestamps.

---

## 7. API and backend flow

All routes are under `/api`, JSON unless noted, cookie-authenticated except where marked **public**. Unsafe methods need the `Origin` header of the allowed frontend and `X-CSRF-Token` (not for the exempt auth paths).

| Method | Endpoint | Purpose | Request | Response | Handler | Flow |
|---|---|---|---|---|---|---|
| POST | `/api/auth/signup` **public** | create account + session | `{name,email,password}` | `{userId,name,email,csrfToken}` + cookie | [`AuthController.signup`](../backend/src/main/java/com/college/building/auth/AuthController.java#L36) | `AuthService.signup` → `SessionService.create` |
| POST | `/api/auth/login` **public** | log in | `{email,password}` | same | `login` L43 | `AuthService.authenticate` (dummy hash when unknown) |
| POST | `/api/auth/logout` **public** | end session | none | 204, cookie cleared | `logout` L51 | `SessionService.invalidate` |
| POST | `/api/auth/forgot-password` **public** | send reset link | `{email}` | 204 always | `forgotPassword` L59 | `PasswordResetService.request` → `ResetMailer` |
| POST | `/api/auth/reset-password` **public** | set a new password | `{token,newPassword}` | 204 | `resetPassword` L65 | `PasswordResetService.reset`, all sessions invalidated |
| GET | `/api/auth/me` | current user + CSRF token | | `AuthResponse` | `me` L73 | from the request's session |
| PUT | `/api/auth/profile` | change name | `{name}` | `AuthResponse` | `updateProfile` L78 | `AuthService.updateName` |
| PUT | `/api/auth/password` | change password | `{currentPassword,newPassword}` | `AuthResponse` + new cookie | `changePassword` L85 | other sessions dropped |
| GET | `/api/projects` | list own projects | | `ProjectSummaryResponse[]` | [`ProjectController.getProjects`](../backend/src/main/java/com/college/building/project/ProjectController.java#L29) | `ProjectService.getProjectsForUser` |
| POST | `/api/projects` | create | `{name,siteWidth,siteLength}` (≥ 10) | `ProjectSummaryResponse` | `createProject` L34 | creates `Project` + `Site` |
| GET | `/api/projects/{id}` | open | | `ProjectDetailResponse` (buildings with snapshots, elements) | `getProject` L39 | `findProjectOwnedByUser` (404 if not yours) |
| DELETE | `/api/projects/{id}` | delete | | 204 | `deleteProject` L44 | cascades to site, buildings, elements |
| PUT | `/api/projects/{id}/layout` | save whole layout | `SaveLayoutRequest` | `ProjectDetailResponse` | [`BuildingController.saveLayout`](../backend/src/main/java/com/college/building/building/BuildingController.java#L26) | `BuildingService.saveLayout` |
| GET | `/api/templates?page&size&q&category&sort&archived` | search | | `PageResponse<TemplateResponse>` (size ≤ 100; sorts name / newest / area) | [`TemplateController.search`](../backend/src/main/java/com/college/building/template/TemplateController.java#L33) | `TemplateRepository.search` JPQL (own + shared) |
| GET | `/api/templates/defaults`, `/categories`, `/by-ids?ids=1,2`, `/{id}` | built-ins, categories, batch load (≤ 200 ids, includes archived), one | | | `defaults` L44, `categories` L49, `byIds` L55, `getOne` L66 | `TemplateService` |
| POST | `/api/templates` | create | `TemplateRequest` (+ geometry) | `TemplateResponse` | `create` L71 | `save` → `GeometryRules.normalise` → template + geometry rows |
| PUT | `/api/templates/{id}` | replace (owner) | `TemplateRequest` | `TemplateResponse` | `update` L76 | revision + 1 |
| GET | `/api/templates/{id}/usage` | where it is used | | `{count, projects:[{projectId,projectName,buildings}]}` | `usage` L81 | `TemplateDistributionRepository.usageOf` |
| POST | `/api/templates/{id}/archive`, `/restore` | hide / unhide | | `TemplateResponse` | L86 / L91 | `manageableOrThrow` |
| DELETE | `/api/templates/{id}` | delete | | 204, or **409** with the buildings that use it | `delete` L96 | see C.8 |
| POST | `/api/files/floor-plans` | upload image (multipart `file`) | PNG/JPEG/WebP ≤ 8 MB | `{key,contentType,size}` | [`FileController.upload`](../backend/src/main/java/com/college/building/storage/FileController.java#L32) | `StorageService.store` |
| GET | `/api/files/{key}` **public** | download image | | bytes, immutable cache, `nosniff` | `download` L39 | key must match the UUID pattern |

**Frontend call sites.** `services/authService.js`, `projectService.js`, `templateService.js`, all through the Axios instance in [`api.js`](../frontend/src/services/api.js) (`baseURL = VITE_API_URL || http://localhost:8080/api`, `withCredentials: true`; the request interceptor adds `X-CSRF-Token`; the response interceptor retries once after `CSRF_INVALID` and calls the unauthorized handler on 401 for non-auth URLs). No GraphQL, WebSockets, server actions or server-sent events were found. Browser storage is used only for the sidebar-collapsed preference.

**Typical flow: Save.** `SiteEditor.performSave` → `projectService.saveLayout` → `PUT /layout` → `CsrfOriginFilter` (Origin + token) → `BuildingService.saveLayout` (ownership, mix check, replace site/buildings/elements, snapshots via `templateService.sanitise` / `snapshotOf`, each template must be visible to the user via `requireVisible`) → `ProjectService.getProjectDetail` → response mapped by `toPlannerProject` → `applyProject` resets history and the saved-snapshot string.

---

## 8. Core techniques and algorithms

Only techniques present in the code are described. **Not present:** Delaunay/CDT triangulation libraries, BVH/spatial indexes for collisions, GPU picking, web workers for detection, WebAssembly geometry, boolean (CSG) operations, Hough-transform or neural-network wall detection.

### 8.1 Coordinate systems
* **Site frame** (metres): origin at the site's top-left corner, x right, z down (SVG-style), y up in 3D. Buildings/elements store their **centre**.
* **Building frame**: origin at the building centre; `buildLayout` places everything relative to it; `transformPolygon` rotates (clockwise on screen) then translates to the site.
* **Template frame**: origin at the top-left of the apartment's bounding box (metres). In the layout the apartment polygon is shifted by its slot origin (`ux`, `uz`).
* **Image frame** (pixels): used only while editing a template; converted by `toMeterGeometry`.
* **3D**: world x = site x, world z = site z, y = height. 3D rotation about Y is the negative of the 2D clockwise angle (`rotation={[0, -rotation·π/180, 0]}`); the extrusion negates the shape's y so that shape (x, y) lands on ground (x, z) after `rotateX(-π/2)` ([`footprint.js:6`](../frontend/src/three/footprint.js#L6)).
* **Screen ↔ world** (2D): `toSite` in `Canvas2D` uses `svg.getScreenCTM().inverse()`; the viewport in `useViewport` is a `viewBox` computed from `{cx, cy, k}` and the container size, so the mapping is linear.

### 8.2 Tower layout (template → floor plan)
*Problem:* turn "N apartments of these templates" into positioned polygons with a corridor and core. *Method:* [`buildLayout`](../frontend/src/planner/layout.js#L113) (see the function table). *Example:* 4 apartments of 9×9 m → two rows of two; left halves flush against a 6 m core, right halves after it; width = 9 + 6 + 9 = **24 m**, depth = 9 + 3 + 9 = **21 m** (the inspector shows "24 × 21 m"); corridors are 9 m long on each side of the core. *Consumed by:* 2D drawing, 3D extrusion, collision pieces, inspector. *Edge cases:* one apartment → no corridor; an odd count puts the extra apartment in row 0; templates of different depths leave a ragged outer end; irregular outlines keep their notch (slot = bounding box); depth is at least `CORE_MIN_DEPTH = 6`. Unit-tested for 1-7 apartments (no overlaps, inside the floorplate) in [`round3.test.js`](../frontend/src/planner/round3.test.js).

### 8.3 Collision, overlap and distance
* **Polygon overlap** (`piecesOverlap`): bounding boxes first, then **ear-clipping triangulation** ([`triangulate`](../frontend/src/planner/geometry.js#L86), handles concave L/U shapes, collinear points, any winding) and a **separating-axis test** per triangle pair ([`trianglesOverlap`](../frontend/src/planner/geometry.js#L140)); shapes that merely share an edge or corner are *not* overlapping (epsilon `1e-6`).
* **Distance** (`polygonDistance` L198): 0 when one polygon contains the other's first point or edges cross, else the minimum segment-to-segment distance (`segmentDistance`). Used for the 3 m gap warning; `bboxesTouch(…, margin)` skips far-apart pairs.
* **Site containment** (`insideSite`): every vertex of every transformed piece must be inside `[0,w]×[0,l]` — exact for a rectangular site.
* *Limits:* O(pairs × triangles²) per check with bounding-box culling; no spatial index. Recomputed on every state change (`useMemo`).

### 8.4 Point-in-polygon, hit testing, picking
* `pointInPolygon` = ray casting (even-odd). Used by room detection, OCR matching, `clipToInterior` and `roomIssues`.
* 2D picking is DOM-based: each building/element is an SVG `<g>` receiving pointer events (selection-frame handles are separate elements); parts carry `data-part`.
* 3D picking uses react-three-fiber's raycaster; parts are identified from `event.intersections[i].object.userData.part`. Dragging does its own ray → plane `y = 0` intersection.

### 8.5 Drag, rotate and resize maths
* Move: `position = pointer − grabOffset`, rounded when Snap is on; a 4 px dead zone distinguishes a click from a drag.
* Rotate: angle = `angleFrom(centre, pointer) + 90` (the handle sits above the item), snapped by `snapAngle` to 15° (Shift / toggle) or 90° (Ctrl/Cmd).
* Resize (parking/basement): the pointer is rotated into the element's frame (`rotatePoint(…, -rotation)`), new width/length derived so the opposite corner stays fixed, the centre shifted by half the change (rotated back).

### 8.6 Camera, zoom and pan
`useViewport` (2D, review canvas, preview): pointer-anchored zoom keeps the world point under the cursor fixed: `newCentre = anchor − (anchor − centre)·k_old/k_new`; exponential smoothing `α = 1 − e^(−16·dt)` per frame; zoom interpolated in log space; the centre is clamped to bounds (the drawing cannot be lost). 3D uses OrbitControls (`zoomToCursor`) plus the clamp described in F.5; toolbar zoom moves the camera along its view vector.

### 8.7 Image → geometry
Described in [E](#e-image-based-floor-plan-detection-and-tracing): Otsu thresholding, morphological closing with prefix sums, border flood fill, largest connected component, Moore boundary tracing, Douglas-Peucker simplification, rectilinearisation (orientation runs with length-weighted coordinates), run-length wall detection with clustering across adjacent scanlines, collinear merging. *Not present:* skew/perspective correction, scale detection from dimension text (the scale is typed by the user).

### 8.8 Room partitioning
[`detectRooms`](../frontend/src/planner/rooms.js#L65): rasterise the outline on a grid of ≈ 360 cells along the longest side; draw walls as barriers ~1.1 cells thick and the outline as a thicker barrier (≈ 1.2 % of the size, because the outline is the outer face while partitions are centre lines); label connected open regions by 4-neighbour flood fill; keep regions ≥ 1.2 % of the footprint; grow each region into adjacent barrier cells so rooms tile up to the wall centre; trace each region with `traceBoundary`, simplify (`simplifyClosed`) and rectilinearise. *Consequence:* a wall that stops short leaves a gap and two rooms merge (the editor highlights open ends). *Limits:* raster approximation; areas of irregular rooms are approximate (`roomMetrics.rectangular` is true only when area / bounding box > 0.97).

### 8.9 Mix → apartment counts
Largest remainder: `exact = pct/total × unitsPerFloor`; take the integer parts, hand the remaining apartments to the largest fractional parts ([`unitTemplates`](../frontend/src/planner/layout.js#L80)). Example: 4 apartments, 60/40 → 2.4 / 1.6 → 2 + 1, remainders .4 / .6 → the second gets the extra → **2 and 2**.

### 8.10 Serialization and reconstruction
Planner ⇄ API mapping in `projectService.js`; geometry normalisation on the server (`GeometryRules.normalise` shifts all coordinates so the outline's bounding box starts at (0,0), rounds to 3 decimals, recomputes areas); template snapshots (`makeSnapshot` ⇄ `effectiveTemplate`) reproduce a building after its template changes; `compareSaved` verifies the round trip.

### 8.11 Caching and optimisation actually present
`useMemo` for layouts, validation and 3D layouts; a triangulation cache on pieces (`piece.tris`); geometry sharing across storeys (one extruded `body`/`slab` per apartment reused by every floor); merged roof-wall geometry; lazy-loaded 3D bundle; lazy OCR import; template cache `templateById` in the editor (replaced when `updatedAt`/`revision` changes); server-side paging of templates; immutable caching of images (`Cache-Control: max-age=365d, immutable`).

---

## 9. State management and data flow

* **Where state lives.** Auth: `AuthContext` (user, status; the CSRF token in a module variable in `api.js`). Planner: `SiteEditor` owns `history = {past, present:{buildings, elements}, future}` (undo/redo covers buildings **and** parking/basements; a drag is one undo step because only its first move records), `site`, `sel = {id, floor, part}`, `expanded` (tree), `templateById`, the view (`2d`/`3d`), snap flags, panel flags, save state and the last-saved JSON. Template wizard: `TemplateWizard` (form, `draft`, `scale`, `method`, image state) + `ReviewWorkspace` (its own undo history, handed back via `historyRef`).
* **Selection** is one object shared by the tree, both canvases and the inspector. Changing the view keeps it (the same `sel` is passed to `Canvas2D` or `SiteScene`).
* **Derived data** is recomputed, never stored: layouts (`buildLayout`), footprints, `validation` (`useMemo` on buildings/elements/site/templates), 3D meshes. Nothing derived is saved.
* **Duplicated copies.** Template geometry exists as the live template (`templateById[id]`) and as a snapshot per mix entry; rendering uses the snapshot. This is deliberate and is how stale-template warnings work. The wizard keeps pixel geometry (`draft`) and derives metres (`confirmed`) on demand; there is no second stored copy.
* **Stale-state protection.** Rooms are re-derived from the current walls (`roomsSig` vs `geometrySignature`); a pending refresh is flushed when leaving the review step (`roomsFor` in `goNext`); detection never overwrites user geometry without asking; `ImageCanvas` and the viewport refit on size change.
* **Reload / reopen.** Everything not saved is lost on reload (a `beforeunload` warning and a router blocker guard against it); history and view/zoom are not persisted. Reopening loads the project, loads the templates used (`GET /templates/by-ids`) plus the defaults, then renders from snapshots.

```mermaid
sequenceDiagram
  actor U as User
  participant C as Canvas2D SVG
  participant S as SiteEditor state
  participant L as layout.js and validation.js
  participant T as SiteScene 3D
  participant A as projectService and API
  U->>C: drag building (pointer capture)
  C->>S: onMove(id, x, z, first) then updateItem then change()
  S->>S: history.present replaced (first move pushes undo)
  S->>L: validateAll(buildings, site, templates, elements)
  L-->>S: messages per id (errors and warnings)
  S-->>C: re-render with new x, z and statuses
  S-->>T: same props if the 3D view is open (re-render)
  T->>T: BuildingModel memo: buildLayout(building, templateById)
  U->>S: Save
  S->>A: saveLayout(projectId, site, buildings, elements)
  A-->>S: saved project (server ids)
  S->>S: applyProject resets history and saved snapshot
```

Editing a template's floor plan and seeing it in 2D and 3D:

```mermaid
sequenceDiagram
  actor U as User
  participant R as ReviewWorkspace
  participant W as TemplateWizard
  participant P as PlanPreview and UnitPreview3D
  participant API as /api/templates
  U->>R: move or delete a wall
  R->>R: history.replace, then after 250 ms refreshRooms(draft)
  R->>W: onDraftChange(draft)
  U->>W: Next to Confirm
  W->>W: roomsFor flushes stale rooms, toMeterGeometry + roomsToMeters
  W->>P: same geometry to the 2D preview and the 3D extrusion
  U->>W: Save
  W->>API: POST or PUT with geometry
  API-->>W: TemplateResponse
  W->>API: GET /templates/id (verification)
  W->>W: compareSaved(sent, stored)
  Note over W: A placed building keeps its snapshot until Update building
```

---

## 10. Installation and local development

**Prerequisites** (as found in the repository): JDK 21 (`java.version` in `backend/pom.xml`), Maven (no wrapper script is committed; use a local Maven), Node.js + npm for the frontend (Vite 5 / Vitest 2 / Playwright 1.48; the Node version used during development was 23.x, a minimum version is **not declared**, so this is unverified for other versions), PostgreSQL for normal use (H2 is only for tests / e2e). Google Chrome for Playwright (`channel: "chrome"`, override with `E2E_CHANNEL`).

1. **Database.** Create an empty database named as in `spring.datasource.url` (default `jdbc:postgresql://localhost:5432/college_building`): `CREATE DATABASE college_building;`. Copy `backend/application-local.properties.example` to `backend/application-local.properties` and set your database password there (the file is ignored by git), or set `DB_PASSWORD`; `DB_URL` and `DB_USERNAME` override the other defaults. Tables and new columns are created/extended automatically on start (`ddl-auto=update`); there are no separate migration scripts. At start the seeder adds the three built-in templates and the migrators repair older rows.
2. **Backend** (port 8080): `cd backend && mvn spring-boot:run`.
3. **Frontend** (port 5173): `cd frontend && npm install && npm run dev`. `npm install` runs `scripts/copy-ocr-assets.mjs` (also before `dev` and `build`), which copies the text-recognition files into `public/ocr`; without them "Read names from picture" reports that it is unavailable.
4. Open `http://localhost:5173`, sign up, create a project.

| Script (`frontend/package.json`) | Purpose |
|---|---|
| `npm run dev` / `build` / `preview` | Vite dev server / production bundle in `dist/` / serve the bundle |
| `npm test` | Vitest, 80 unit tests (`src/**/*.test.js`) |
| `npm run e2e` | Playwright (needs backend + frontend running) |
| `npm run ocr:assets` | re-copy the OCR files |

| Backend command | Purpose |
|---|---|
| `mvn test` (in `backend/`) | 50 JUnit tests on in-memory H2 |
| `mvn spring-boot:run -Pe2e -Dspring-boot.run.profiles=e2e` | run against in-memory H2 (`create-drop`) for browser tests |
| `java -jar target/building-1.0.0.jar --spring.profiles.active=prod` | production-style run (**unverified** here: no deployment script exists); HTTPS only |

**If you already run your own copy on 8080/5173,** run the test stack on other ports: `SERVER_PORT=8081 APP_ALLOWED_ORIGIN=http://localhost:5175 mvn spring-boot:run -Pe2e -Dspring-boot.run.profiles=e2e`, `VITE_API_URL=http://localhost:8081/api npx vite --port 5175 --strictPort`, then `E2E_API=http://localhost:8081/api E2E_ORIGIN=http://localhost:5175 npm run e2e`.

**Lint/format:** no scripts or configuration found.

---

## 11. Configuration and environment variables

Keep everything secret out of git: use environment variables, or `backend/application-local.properties` (ignored by git, imported by `application.properties` through `spring.config.import`). The repository contains no default database password.

| Variable | Purpose | Required? | Used in | Example |
|---|---|---|---|---|
| `DB_URL` | JDBC URL | no (dev default is localhost) | `application.properties` | `jdbc:postgresql://localhost:5432/college_building` |
| `DB_USERNAME` | DB user | no (dev default) | same | `postgres` |
| `DB_PASSWORD` | DB password | **yes**, unless set in `application-local.properties` | same | `<your-password>` |
| `APP_ALLOWED_ORIGIN` | the only origin for CORS, the CSRF origin check and reset links | prod: yes | `application.properties`, `SecurityConfig`, `CsrfOriginFilter`, `PasswordResetService` | `https://app.example.com` |
| `APP_STORAGE_DIR` | the dev outbox, and images uploaded by older versions (newer ones are in the table `stored_images`) | no | `application.properties`, `StorageService`, `ResetMailer` | `./uploads` |
| `BREVO_API_KEY` | key from brevo.com, switches on password reset e-mails | no | `application.properties`, `ResetMailer` | `<your-key>` |
| `MAIL_FROM` | sender of those e-mails, must be verified at Brevo | with `BREVO_API_KEY` | same | `planner@example.com` |
| `APP_CSRF_SECRET` | stable HMAC secret for CSRF tokens | prod: yes (`prod` profile requires it) | `application-prod.properties` | `<long-random-string>` |
| `APP_COOKIE_DOMAIN` | cookie domain (prod, optional) | no | `application-prod.properties` | `api.example.com` |
| `SERVER_PORT` | HTTP port (Spring relaxed binding of `server.port`) | no | Spring Boot | `8081` |
| `VITE_API_URL` | API base URL for the browser | no (default `http://localhost:8080/api`) | [`api.js`](../frontend/src/services/api.js), `frontend/.env` (copy of `.env.example`) | `http://localhost:8080/api` |
| `E2E_API`, `E2E_ORIGIN`, `E2E_CHANNEL` | Playwright targets / browser | no | [`e2e/helpers.js`](../frontend/e2e/helpers.js), [`playwright.config.js`](../frontend/playwright.config.js) | `http://localhost:8081/api` |

Other properties (not env-mapped) in `application.properties`: `app.session.cookie-name` (`BP_SESSION`), `app.session.idle-minutes` (480), `app.session.absolute-days` (7), `app.session.rotate-minutes` (15), `app.cookie.secure/same-site/path/domain`, `app.security.csrf-secret` (empty = random per start), `app.storage.max-image-bytes` (8388608), `app.storage.max-total-bytes` (314572800, all images together), multipart limits 8 MB / 9 MB, `spring.jpa.open-in-view=false`. Optional mail: `spring.mail.host` (+ `app.mail.from`).

**Profiles.** *default*: HTTP cookie (`secure=false`), long sessions, `ddl-auto=update`. *prod* ([`application-prod.properties`](../backend/src/main/resources/application-prod.properties)): `Secure` cookie, 120 min idle / 3 days absolute, required CSRF secret, forwarded-headers strategy. *e2e* ([`application-e2e.properties`](../backend/src/main/resources/application-e2e.properties)): H2 in memory, `create-drop`, storage `./uploads-e2e`. Tests use `src/test/resources/application-test.properties`.

---

## 12. Security, performance and limitations

**Evidence-based security properties** (covered by tests in `AuthSecurityTest`, `SecureCookieTest`, `PasswordResetTest`, `TemplateApiTest`, `TemplateDeletionTest` unless noted):
* Session token never in `localStorage`/`sessionStorage`; HttpOnly + SameSite cookie; hashed at rest; idle/absolute expiry; rotation; fixation protection.
* CSRF: Origin check + HMAC token; CORS restricted to one origin; security headers: `nosniff`, `X-Frame-Options: DENY`, cache control.
* BCrypt cost 12; equal-time login failure; generic forgot-password answer.
* Ownership scoping everywhere (404 for foreign data); built-in/shared templates cannot be changed, archived or deleted.
* Upload restrictions: size cap, magic-byte type check, random server-chosen name, key pattern check and a `startsWith(root)` check on read (path traversal), `nosniff`, inline disposition.
* Input validation on all request records and on geometry (see J).

**Findings / gaps to know about**
* `GET /api/files/{key}` is **public** (needed so `<img>` works without the cookie); security rests on unguessable UUID names. Anyone with a link can read an uploaded floor plan. Images that no template uses are deleted after a day (`StorageService.purgeUnused`).
* No rate limiting or account lockout was found (login, signup, forgot-password).
* The server does not enforce placement rules (overlap/boundary): the client can save any positions within the ±100000 m request range.
* `spring.jpa.hibernate.ddl-auto=update` is used in the default profile; convenient, but not a managed migration process.
* No lint, no CI, no dependency audit in the repository (`npm install` reports advisories; not reviewed here).
* Logging: SLF4J is used in `GlobalExceptionHandler` (unexpected errors with stack trace) and the start-up tasks; there is no logging configuration, request logging or audit log.
* Accessibility: many controls have ARIA labels/roles, dialogs trap focus, the tree implements arrow-key navigation, and an e2e test checks that icon-only controls have names; no screen-reader testing, colour-contrast audit or cross-browser testing (only Chrome) was performed.

**Performance.** Detection runs on the main thread (images up to 1400 px; the UI shows a progress indicator but is not interactive during the run). Room detection and validation recompute on edits; there is no benchmark for large projects (**Needs verification**). 3D creates one mesh per apartment per storey; geometries are disposed on unmount/change. OCR of an 800×600 test image took ≈ 0.4 s in the development environment; the first run also loads ≈ 3 MB of model data.

---

## 13. Testing, debugging and troubleshooting

### Suites
| Suite | Location | Run | Count (2026-10-16) |
|---|---|---|---|
| Backend JUnit + MockMvc (H2, `test` profile) | [`backend/src/test/java`](../backend/src/test/java/com/college/building): `AuthSecurityTest` (20), `PasswordResetTest` (4), `SecureCookieTest`, `BuildingRotationTest`, `ElementsAndSnapshotsTest` (8), `ProjectLayoutTest` (5), `TemplateApiTest` (6), `TemplateDeletionTest` (4) | `cd backend && mvn test` | 50 passed |
| Frontend unit (Vitest) | [`frontend/src/planner/*.test.js`](../frontend/src/planner) and `utils/dates.test.js`: `planner` (geometry, mix, layout, validation), `extraction`, `floorplan`, `rooms`, `round2` (snapshots, invalid geometry, elements), `round3` (OCR matching, save-compare, rooms follow walls, circulation, mix replace, messages) | `cd frontend && npm test` | 80 passed |
| End-to-end (Playwright, real Chrome, real backend) | [`frontend/e2e`](../frontend/e2e): `app` (8), `auth` (9), `planner` (17), `round2` (13), `round3` (16), `templates` (6), `visual` (1, screenshots) | start backend + frontend, then `npm run e2e` | 70 specs; last full run 69 passed + 1 timing flake that passed on re-run |

Test support: `TestSupport.java` (signs up users, builds cookie + CSRF headers), `e2e/helpers.js`, `e2e/wizard-helpers.js`. The e2e specs read `window.__r3f` (dev build only) to inspect the 3D scene.

### Tracing a feature from UI to logic
1. Find the component by its label or `data-testid` (the e2e specs list many), e.g. the save button `data-testid="save-button"` → `EditorToolbar` → `SiteEditor.handleSave`.
2. Follow state: handler → `change()`/`updateItem()` → `history.present` → props of `Canvas2D`/`SiteScene`.
3. Follow data: `services/*.js` → controller → service → repository (table list in section 6).

### Diagnosing
* **API:** browser devtools Network tab; `GET /api/auth/me` returns 401 when logged out; 403 with code `CSRF_INVALID` means a missing `X-CSRF-Token` or a wrong `Origin` / `APP_ALLOWED_ORIGIN`. Unexpected server errors are logged by `GlobalExceptionHandler`.
* **Database:** inspect the tables listed in section 6 (e.g. `floor_plan_geometry.rooms_json`, `building_template_distribution.snapshot_json`).
* **Geometry:** the pure functions in `frontend/src/planner` can be called from a Vitest test (see existing tests for fixtures). The review workspace shows every outline/wall/room problem; the server returns the first geometry error in `message`.
* **3D / state sync:** in dev, `window.__r3f.scene` exposes the scene (objects carry `userData.part` / `userData.buildingId`; `name="selection-outline"` marks outlines).
* **Verified known issues:** none open at the last full test run. **Suggestions (not verified failures):** if the 3D view is blank, check WebGL support; if OCR reports "not available", check that `frontend/public/ocr` exists (`npm run ocr:assets`); if a template cannot be deleted, open it: the dialog names the buildings that use it.

---

## 14. Feature status and implementation gaps

A static reading cannot prove that a feature works in a running application; "Evidence" cites source and tests.

| Feature | Status | Evidence | Missing or incomplete parts |
|---|---|---|---|
| Sign up / log in / sessions / CSRF | Implemented and verified by tests | `auth/*`, `AuthSecurityTest` | no rate limiting; real SMTP not tested |
| Projects: create / open / save / delete | Implemented and verified by tests | `ProjectController`, `ProjectLayoutTest`, e2e `app`/`planner` | no rename, duplicate or pagination |
| Site plan editing (move/rotate/resize, snap, undo) | Implemented and verified by tests | `Canvas2D`, e2e `planner`, `round2` | resizing only for parking/basement |
| Placement validation | Implemented and verified by tests | `validation.js`, `planner.test.js`, e2e | not enforced on the server |
| Apartment mix | Implemented and verified by tests | `mix.js`, `BuildingService.validateMix` | |
| Templates: library, create, edit, preview | Implemented and verified by tests | `TemplateService`, `TemplateApiTest`, e2e `templates` | |
| Template delete / archive / restore | Implemented and verified by tests | `TemplateDeletionTest`, e2e `round3` T-1 | uploaded image files are not removed on delete |
| Floor-plan detection | Implemented (classical image processing), **quality unverified on real plans** | `extraction.js`, `extraction.test.js` (synthetic plans) | doors/windows, diagonal and curved walls, skew correction |
| Manual tracing and review workspace | Implemented and verified by tests | `ReviewWorkspace`, e2e `round2`/`round3` | no keyboard-only corner editing |
| Rooms from walls, labels, issues | Implemented and verified by tests | `rooms.js`, `rooms.test.js`, `round3.test.js` | raster approximation; hand-drawn rooms do not follow walls |
| OCR room names | Implemented; tested on one synthetic labelled plan | `ocr.js`, e2e N-2 | English printed text only; accuracy on real plans **Needs verification** |
| Save-and-compare of template geometry | Implemented and verified by tests | `templateVerify.js`, e2e | |
| 3D site view, selection, drag, floors, parts | Implemented and verified by tests | `SiteScene.jsx`, e2e `round3` S-1/S-2/S-3 | no rotation handle; performance on large projects not measured |
| Corridor / lift / stairs | Partially implemented: generated, selectable, **not stored or editable** | `buildLayout`, `round3.test.js` | per-template circulation, editable sizes |
| Per-floor templates or properties | **Not found** | `Building` has a single floor count | |
| Doors / windows / openings | **Not found** | | |
| User roles / admin | **Not found** | | |
| Export / import / sharing | **Not found** | | |
| Deployment, CI, Docker, lint configuration | **Not found** | | |
| Mobile / touch editing | Partially implemented / Needs runtime testing | pinch/touch code in `useViewport`, mobile drawer e2e | planner usability on phones unverified |

---

## 15. Developer guide: where to make changes

| Task | Look at |
|---|---|
| Change the toolbar | [`EditorToolbar.jsx`](../frontend/src/components/planner/EditorToolbar.jsx), props wired in [`SiteEditor.jsx`](../frontend/src/pages/SiteEditor.jsx) (render section near the end) |
| Change the sidebar / header shell | [`AppShell.jsx`](../frontend/src/components/AppShell.jsx), [`layout.css`](../frontend/src/styles/layout.css) |
| Change the site tree | [`SiteTree.jsx`](../frontend/src/components/planner/SiteTree.jsx); expansion state is in `SiteEditor` (`expanded`, `toggleNode`) |
| Add a property to buildings | frontend: `buildingFor` + [`BuildingInspector.jsx`](../frontend/src/components/planner/BuildingInspector.jsx) + [`projectService.js`](../frontend/src/services/projectService.js) (`toPlannerBuilding`, `saveLayout`); backend: [`Building.java`](../backend/src/main/java/com/college/building/building/Building.java) (nullable boxed column), [`SaveLayoutRequest.java`](../backend/src/main/java/com/college/building/building/SaveLayoutRequest.java), [`BuildingResponse.java`](../backend/src/main/java/com/college/building/building/BuildingResponse.java), `BuildingService.toBuilding`; add a test in `ProjectLayoutTest` |
| Add or change a built-in apartment template | [`TemplateSeeder.java`](../backend/src/main/java/com/college/building/template/TemplateSeeder.java) `DEFAULTS` (existing databases keep their rows: the seeder only fills missing geometry); thumbnails in `frontend/public/templates` |
| Change how templates become geometry | [`layout.js`](../frontend/src/planner/layout.js) (`templateOutline`, `effectiveTemplate`, `buildLayout`) |
| Change the tower layout / corridor / core | `buildLayout` and the constants `CORRIDOR`, `CORE_WIDTH`, `CORE_MIN_DEPTH`; drawing in `Canvas2D.circulation` and `BuildingModel`; tests in [`round3.test.js`](../frontend/src/planner/round3.test.js) |
| Change 2D site drawing behaviour | [`Canvas2D.jsx`](../frontend/src/components/planner/Canvas2D.jsx) (pointer handlers, `renderSelectionFrame`), pan/zoom in [`useViewport.js`](../frontend/src/hooks/useViewport.js) |
| Change floor-plan (wizard) editing | [`ReviewWorkspace.jsx`](../frontend/src/components/floorplan/ReviewWorkspace.jsx), helpers in [`floorplan.js`](../frontend/src/planner/floorplan.js) and [`rooms.js`](../frontend/src/planner/rooms.js) |
| Change detection | [`extraction.js`](../frontend/src/planner/extraction.js) (`extractFloorPlan` thresholds), tests in `extraction.test.js` |
| Change OCR behaviour | [`ocr.js`](../frontend/src/planner/ocr.js), assets via [`copy-ocr-assets.mjs`](../frontend/scripts/copy-ocr-assets.mjs) |
| Change 3D geometry generation | [`BuildingModel.jsx`](../frontend/src/three/BuildingModel.jsx), [`footprint.js`](../frontend/src/three/footprint.js), [`ElementModel.jsx`](../frontend/src/three/ElementModel.jsx) |
| Change floor stacking / heights | `BuildingModel` (`y = floor × floorHeight`, `SLAB`), inspector fields; validation `FLOORS` rule |
| Fix selection or drag behaviour | 2D: `Canvas2D.handleItemDown/handleMove`; 3D: `SiteScene.SceneRuntime.begin`, `pointerToGround`; shared selection: `SiteEditor.select` |
| Change validation rules | [`validation.js`](../frontend/src/planner/validation.js) (messages carry `text` + `fix`); server rules: `GeometryRules`, `BuildingService.validateMix`, request records |
| Change project persistence | [`BuildingService.saveLayout`](../backend/src/main/java/com/college/building/building/BuildingService.java#L31), `ProjectService`, the entities, `projectService.js` |
| Add an API endpoint | a controller in the feature package, a service method, a repository query, a frontend function in `services/`; remember CORS allows only GET/POST/PUT/DELETE/OPTIONS and CSRF applies to unsafe methods ([`SecurityConfig`](../backend/src/main/java/com/college/building/config/SecurityConfig.java#L40)); add a test using `TestSupport` |
| Change authentication or session lifetimes | `application*.properties`, `SessionService`, `SessionCookies`, `CsrfOriginFilter` |
| Change template deletion/archive rules | `TemplateService.delete/archive/manageableOrThrow`, [`TemplateDetailDialog.jsx`](../frontend/src/components/templates/TemplateDetailDialog.jsx) |
| Change styling | design tokens in [`tokens.css`](../frontend/src/styles/tokens.css), planner CSS in [`planner.css`](../frontend/src/styles/planner.css) |

---

## 16. Improvement ideas (proposals, not implemented)

Everything in this section is a **suggestion**. None of it exists in the code today; each idea is tied to a gap or risk documented above. *Impact* = value to users or maintainers, *Effort* = rough size (S = hours, M = days, L = weeks).

### Security and data safety
| Idea | Why (evidence in this README) | Impact | Effort |
|---|---|---|---|
| Fail fast with a clear message when `DB_PASSWORD` is missing | an empty password only shows up as a connection error at start-up | Low | S |
| Rate limiting / temporary lockout on login, signup and forgot-password | no rate limiting found (4I, 12) | High | M |
| Delete orphaned image files when a template is deleted or its image replaced; optionally serve images only to the owner (signed, expiring URLs instead of a public capability URL) | public `GET /api/files/{key}`, no cleanup (12) | Medium | M |
| Re-check placement on the server (inside the site, no overlap) or at least flag saved layouts that violate it | server does not enforce placement (4B, 12) | Medium | L |

### Data model and persistence
| Idea | Why | Impact | Effort |
|---|---|---|---|
| Replace `ddl-auto=update` with Flyway/Liquibase migrations, and use PostgreSQL (Testcontainers) in tests instead of H2 | no migration scripts; tests run on H2 (6, 13) | High | M |
| Optimistic locking (version column) or a "last saved" check on `PUT /layout` so two browser tabs cannot silently overwrite each other | save replaces the whole layout (4A) | Medium | S |
| Incremental saves (autosave of changed buildings) and a recoverable draft after a crash | everything unsaved is lost on reload (9) | Medium | M |
| Project rename, duplicate, and a paginated / searchable list on the server | not found, list is not paginated (4A) | Medium | S |
| Store circulation (corridor, lift, stairs sizes) per tower or per template instead of fixed constants | generated, not editable (4G) | Medium | M |
| Per-floor variation (e.g. ground-floor lobby, different mix on upper floors) | all floors identical (4G) | Medium | L |

### Floor-plan detection and geometry
| Idea | Why | Impact | Effort |
|---|---|---|---|
| Move detection and room extraction into a **Web Worker** so the page stays responsive | runs on the main thread (12) | Medium | S |
| Doors and windows (openings) in the geometry model and in room detection (rooms currently merge when a wall stops short) | not found (4E, 8.8) | High | L |
| Diagonal walls (Hough-style line detection), perspective/skew correction, scale from printed dimensions | axis-aligned walls only (4E, 8.7) | Medium | L |
| Test detection and OCR on a small set of real plans and publish accuracy numbers | only synthetic plans are tested (4E, 14) | High | M |
| Offer an OCR language/model choice and a confidence display per suggested name | English only, fixed threshold 55 (4E) | Low | S |
| A spatial index (grid or R-tree) for collision checks when projects hold many buildings | pairwise checks with bounding-box culling (8.3) | Low | M |

### 3D and rendering
| Idea | Why | Impact | Effort |
|---|---|---|---|
| Merge or instance storey meshes (one `InstancedMesh` per apartment type) and add level-of-detail for distant towers | one mesh per apartment per storey (4F) | Medium | M |
| An on-canvas rotation gizmo and camera presets (top, front, isometric) in 3D | no 3D rotation handle (4F) | Medium | M |
| Shadows, sun direction and basic materials (windows, balconies) for a more readable model | flat-coloured extrusions (4F) | Low | M |
| Measure performance with a large synthetic project and set budgets in a test | no benchmark (12) | Medium | S |
| Split the large vendor chunk (the build reports ~839 kB for the three.js bundle) with `manualChunks` | build warning on chunk size | Low | S |

### User experience
| Idea | Why | Impact | Effort |
|---|---|---|---|
| Export: PNG/PDF of the plan, glTF of the 3D model, DXF or JSON of a template; import/export templates between users | no export found (4K, 14) | High | M |
| Keyboard-only editing of corners and walls in the template editor, and a screen-reader pass | pointer-only corner editing (4D, 12) | Medium | M |
| A guided first-run (sample project, tooltips for right-drag pan and Shift+click floor selection) | gestures are not discoverable outside the hint line | Medium | S |
| Touch-first controls for the planner (larger handles, long-press menu) after real device testing | mobile editing unverified (4H) | Medium | M |
| Template sharing between users (copy a shared template to "my templates") | only owner or built-in/shared (4C) | Low | M |

### Engineering and operations
| Idea | Why | Impact | Effort |
|---|---|---|---|
| ESLint + Prettier, then gradually TypeScript for `frontend/src/planner` (pure, well-tested logic) | no lint, no types (2) | Medium | M |
| CI pipeline running `mvn test`, `npm test` and Playwright on every change | no CI found (2, 12) | High | M |
| Dockerfile + `docker compose` (PostgreSQL, backend, frontend) and a documented production deployment | no deployment files (2, 10) | High | M |
| Declare Node and Java versions (`engines`, `.nvmrc`, Maven enforcer) | minimum Node version undeclared (10) | Low | S |
| Structured logging, a request-id, and error tracking (e.g. Sentry) on both sides | no logging configuration (12) | Medium | M |
| Run e2e on Firefox and WebKit as well as Chrome; add an automated accessibility check (axe) | Chrome only (12) | Medium | M |

**Suggested order:** (1) add CI, (2) migrations + PostgreSQL tests, (3) rate limiting and image cleanup, (4) exports, (5) detection on real plans (with a worker), (6) openings (doors/windows) and per-template circulation.

---

## 17. Glossary

| Term | Meaning in this project |
|---|---|
| **Site** | the rectangular plot of a project (metres) |
| **Tower / building** | one `Building`: floors × apartments generated from templates |
| **Apartment template** | the layout of one apartment (rectangle or traced outline with walls and rooms) |
| **Mix / distribution** | percentage of the apartments on each floor that use each template (sums to 100) |
| **Snapshot** | copy of a template stored in a building when it was placed; the building renders from it so later template edits do not change it until *Update building* |
| **Revision** | counter on a template, increased on every edit; compared with the snapshot's revision |
| **Footprint** | the outline polygon of an apartment or building on the ground |
| **Outline / wall / room** | closed boundary polygon / line segment `[x1,y1,x2,y2]` / region bounded by outline + walls |
| **Draft** | geometry produced by detection that the user must review; once edited it is the user's geometry |
| **Estimated / confirmed (size)** | scale guessed from the picture (longest side 10 m) vs typed by the user |
| **Circulation / core / lobby** | the shared corridor, and the lift + stairs block (with the lobby where they meet) in the middle of it |
| **Part** | a selectable piece of a building: `unit:n`, `lift`, `stairs`, `corridor:n`, `lobby`, `service` |
| **viewBox** | the SVG rectangle of the world currently shown; changing it pans/zooms |
| **Pointer capture** | browser feature that keeps sending pointer events to one element during a drag |
| **Ear clipping** | cutting a polygon into triangles by repeatedly removing "ears" |
| **Separating-axis test** | two convex shapes do not overlap if a separating line exists; used on triangles |
| **Ray casting (point in polygon)** | shoot a ray from the point; an odd number of edge crossings means inside |
| **Raycaster / picking (3D)** | a ray from the camera through the pointer is intersected with the scene to find the object under the cursor |
| **Extrusion** | pushing a 2D outline upward to make a 3D prism |
| **Otsu threshold** | automatic choice of the grey level that best separates "ink" from "paper" |
| **Morphological closing** | dilate then erode: fills small gaps in lines (doors, windows) |
| **Flood fill** | spreading from a start pixel/cell through connected empty cells |
| **Douglas-Peucker** | simplifies a polyline by dropping points closer than ε to the straight line |
| **OCR** | optical character recognition (here: tesseract.js, English) |
| **CSRF** | an attack where another site makes your browser send a request with your cookie; defended with an Origin check + token |
| **HttpOnly cookie** | a cookie JavaScript cannot read |
| **Capability URL** | a URL that is secret because it is unguessable (used for image files) |
| **R3F** | `@react-three/fiber`, the React renderer for three.js |
