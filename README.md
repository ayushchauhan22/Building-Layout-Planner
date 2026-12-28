# Building Layout Planner

A web application for planning an apartment complex. Draw a site, place towers, parking areas and basements on it, and see the result in 2D and 3D. Apartment templates can be created from a picture of a floor plan: the app detects the outline and walls, and you correct them before saving.

Built as a college project with **React, Three.js, Spring Boot and PostgreSQL**.

![3D view of a site with an apartment tower](docs/screenshots/planner-3d.png)

## Features

- **Site planner:** place, move, rotate, resize and duplicate towers, parking areas and basements, with snapping and undo/redo.
- **2D and 3D views:** the same layout and selection in both; objects can be dragged in 3D too.
- **Apartment mix:** choose what share of each floor uses each apartment template. The corridor, lift and stairs are generated for you.
- **Templates from pictures:** upload a floor plan, let the app detect the outline and internal walls, then edit the walls and label the rooms. Room names can be read from the picture with OCR.
- **Placement checks:** warnings when objects overlap, leave the site or stand too close together.
- **Accounts:** sign-up, login and password reset. Each user only sees their own projects.

| 2D planner | Template wizard |
|---|---|
| ![2D site plan](docs/screenshots/planner-2d.png) | ![Reviewing a detected floor plan](docs/screenshots/template-wizard.png) |

## Tech stack

| Part | Technology |
|---|---|
| Frontend | React 18, Vite 5, React Router, Axios, plain CSS |
| 3D | Three.js with React Three Fiber and Drei |
| Floor-plan detection | Own image processing in the browser, tesseract.js for OCR |
| Backend | Java 21, Spring Boot 3.3 (Web, Security, Data JPA, Validation, Mail) |
| Database | PostgreSQL (H2 in memory for tests) |
| Tests | JUnit 5 and MockMvc, Vitest, Playwright |

## Getting started

You need **JDK 21**, **Maven**, **Node.js** with npm, and **PostgreSQL**.

### 1. Clone the repository

```bash
git clone https://github.com/ayushchauhan22/Building-Layout-Planner.git
cd Building-Layout-Planner
```

### 2. Create the database

```sql
CREATE DATABASE college_building;
```

The tables and three built-in apartment templates (2, 3 and 4 BHK) are created when the backend first starts.

### 3. Set your database password

Copy `backend/application-local.properties.example` to `backend/application-local.properties` and put your PostgreSQL password in it. Git ignores the new file, so the password stays on your computer.

### 4. Start the backend

```bash
cd backend
mvn spring-boot:run
```

It runs on `http://localhost:8080`.

### 5. Start the frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`, sign up and create a project. To try the template wizard, upload one of the sample floor plans from the [`png`](png) folder.

## Configuration

The defaults work for local development, apart from the database password. Override them with environment variables:

| Variable | Purpose | Default |
|---|---|---|
| `DB_URL` | Database address | `jdbc:postgresql://localhost:5432/college_building` |
| `DB_USERNAME` | Database user | `postgres` |
| `DB_PASSWORD` | Database password | none |
| `APP_ALLOWED_ORIGIN` | Address of the frontend | `http://localhost:5173` |
| `BREVO_API_KEY`, `MAIL_FROM` | Send password reset emails through [Brevo](https://www.brevo.com) | none, links are written to `uploads/dev-outbox` |
| `VITE_API_URL` | Address of the API, used by the frontend | `http://localhost:8080/api` |

The `prod` profile also needs `APP_CSRF_SECRET` and must be served over HTTPS. The [technical documentation](docs/TECHNICAL_DOCUMENTATION.md#11-configuration-and-environment-variables) lists every setting.

## Running the tests

| Tests | Command |
|---|---|
| Backend (in-memory database) | `cd backend && mvn test` |
| Frontend unit tests | `cd frontend && npm test` |
| Browser tests | `cd frontend && npm run e2e` |

The browser tests need Google Chrome and a running frontend and backend. Start the backend for them with `mvn spring-boot:run -Pe2e -Dspring-boot.run.profiles=e2e`, which uses an in-memory database instead of your own.

## Project structure

```text
├── backend/           Spring Boot REST API
│   └── src/main/java/com/college/building/
│       ├── auth/      sign-up, login, sessions, password reset
│       ├── project/   projects and sites
│       ├── building/  towers and saving a layout
│       ├── template/  apartment templates and their geometry
│       └── storage/   uploaded floor-plan pictures
├── frontend/          React application
│   ├── e2e/           browser tests
│   └── src/
│       ├── pages/     dashboard, planner, templates, settings
│       ├── components/
│       ├── planner/   layout, detection and validation logic, with unit tests
│       └── three/     3D scene and models
├── png/               sample floor plans to try
└── docs/              technical documentation and screenshots
```

## Known limitations

- Detection finds straight horizontal and vertical walls only. Doors, windows, and diagonal or curved walls are not detected, so always check the result.
- All floors of a tower share the same layout.
- Layouts cannot be exported to PDF or CAD formats yet.
- Placement checks run in the browser; the server does not repeat them.

## Documentation

- [Technical documentation](docs/TECHNICAL_DOCUMENTATION.md): architecture, data model, API, algorithms and developer guide

## Author

**Ayush Chauhan** ([@ayushchauhan22](https://github.com/ayushchauhan22))
