<!--
SPDX-FileCopyrightText: 2024 Ondsel <development@ondsel.com>
SPDX-FileCopyrightText: 2026 Amritpal Singh <amrit3701@gmail.com>

SPDX-License-Identifier: AGPL-3.0-or-later
-->

# Lens Platform

## Getting Started

### Clone the repository with submodules

```bash
git clone --recurse-submodules https://github.com/FreeCAD/Ondsel-Server.git Lens
cd Lens
```

## Installation

You can install Lens in two ways:

1. Using docker-compose (Recommended, only requires Docker)
2. Manual installation (Requires all dependencies)

### Prerequisites for docker-compose

- [Install Docker](https://docs.docker.com/engine/install/)

### Prerequisites for manual installation

- [Install MongoDB](https://www.mongodb.com/docs/manual/installation/)
- [Install NodeJS](https://nodejs.org/en/download)
- [Install Docker](https://docs.docker.com/engine/install/) (needed for FC-Worker)

### Using docker-compose (Recommended)

This is the easiest way to run the entire application stack.

#### Create environment file

```bash
cp env.example .env
# or for using AWS S3 for storage:
cp env.with-aws.example .env
```

Then set `FEATHERS_SECRET` in `.env` to a random value. It signs every login token,
so anyone who knows it can sign in as any user, and the backend refuses to start without it:

```bash
openssl rand -base64 48
```

#### Start the server

```bash
# With analytics (recommended):
docker-compose --profile matomo-enabled up --build -d

# Without analytics (with VITE_MATOMO_URL empty in .env):
docker-compose up --build -d

# Rebuild the frontend on env change:
docker-compose build --no-cache frontend

# For development:
docker-compose -f docker-compose.dev.yml --profile matomo-enabled up --build -d

# To use prebuild docker images
docker-compose -f docker-compose.prebuilds.yml --profile matomo-enabled up --build -d

# With Keycloak (local OIDC for testing):
docker-compose -f docker-compose.dev.yml --profile keycloak up --build -d

# Seed OIDC site-config to point at the local Keycloak (one-time, idempotent):
docker-compose -f docker-compose.dev.yml exec backend npm run migration seedDevKeycloakOidcSiteConfig

# Restart backend so the new OIDC config is picked up:
docker-compose -f docker-compose.dev.yml restart backend
```

That's it! The application should now be running at <http://localhost:3000>

The first start also downloads the KiCad 3D model library (about 5 GB) before the worker comes up. The comments in `env.example` explain how to turn it off.

#### Default Credentials

##### Matomo Analytics

- URL: <http://localhost:7000>
- Username: admin
- Email: <admin@local.test>
- Password: <admin@local.test>

##### Frontend Application

- URL: <http://localhost:3000>
- Email: <admin@local.test>
- Password: the value of `DEFAULT_ADMIN_PASSWORD`, or if that is unset, a random password printed once in the backend log when the admin user is created (`docker compose logs backend | grep "generated password"`)

##### Keycloak (local OIDC)

- URL: <http://localhost:8090>
- Admin username: admin
- Admin password: the value of `KEYCLOAK_ADMIN_PASSWORD`, which must be set: Keycloak will not start without it
- Test user email: <admin@local.test>
- Test user password: <admin@local.test>

These credentials can be customized using environment variables in the `.env` file.

**Note:** For production environments, it's strongly recommended to change these default credentials using environment variables.

### Manual Installation

#### Running MongoDB

- Install MongoDB
- Start the MongoDB service: `systemctl start mongodb`
- If necessary, remove an old database: `od-backend-db`, for example using MongoDB Compass

#### Running frontend

- Go to the `frontend` directory
- Rename `env.example` to `.env` (Or export variables)
- Install frontend dependencies `npm ci`
- Finally, run server `npm run dev`

```bash
cd frontend
mv env.example .env
set -a; . ./.env; set +a
npm ci
npm run dev
```

To run from Docker, recompile with:

```bash
sudo docker build -t frontend .
```

and run (or re-run) with:

```bash
sudo docker run --env-file .env -p 80:80 --rm --name frontend frontend:latest
```

If it is required to make the server accessible on the local network, change
the environment variable below in `.env` and use the hostname or IP address
where the backend is available.

```bash
VITE_APP_API_URL=http://<host-or-ip-of-backend>:3030/
```

Then run the frontend with:

```bash
npm run dev -- --host 0.0.0.0
```

#### Running backend

- Go to the `backend` directory
- Rename `env.example` or `env.with-aws.example` (for using AWS S3 for storage) to `.env` (Or export variables)
- Set `FEATHERS_SECRET` in `.env` to a random value (`openssl rand -base64 48`); the backend refuses to start without it
- Install backend dependencies `npm ci`
- Run the required migrations (see below)
- Finally, run server `npm run dev`

```bash
cd backend
mv env.example .env # or `mv env.with-aws.example .env` for using AWS S3 for storage
set -a; . ./.env; set +a
npm ci
```

##### Running Migrations

When running the backend for the first time, you need to run migrations to set up the database. These are automatically handled by `entry.sh` when using docker-compose, but must be run manually otherwise.

```bash
npm run migration addInitialTosPp                # Creates placeholder Terms of Service and Privacy Policy
npm run migration createDefaultSiteConfig        # Creates default site configuration for branding
npm run migration addDefaultAdminUser            # Creates admin user (email: admin@local.test, password: DEFAULT_ADMIN_PASSWORD or a random one, printed)
npm run migration createDefaultPublisherEntries  # Creates publisher entries for software releases page
```

Then start the server:

```bash
npm run dev
```

#### Running FC-Worker

The FC-Worker is a submodule and has its own [repository](https://github.com/FreeCAD/FC-Worker).

- Go to the `FC-Worker` directory
- Build the docker image (`docker-compose build`)
- Run the docker image (`docker-compose up -d`)

```bash
cd FC-Worker
docker-compose build
docker-compose up -d
```

Check if it works:

```bash
curl -v http://127.0.0.1:9000/2015-03-31/functions/function/invocations -X POST -H "Content-Type: application/json" -d '{"command":"health_check"}'
```

## Documentation

Additional documentation is available in the [`docs/`](docs/) directory:

- **[Admin Panel Guide](docs/admin-panel.md)** - Configure branding, OAuth, software releases, and user management
- **[TrueNAS Installation](docs/lens-truenas-app.md)** - Install Lens on TrueNAS SCALE
- **[Migration Guide](docs/migration.md)** - Upgrade existing deployments to latest version
- **[KiCad Support](docs/kicad.md)** - Upload KiCad boards and view them in 3D and KiCanvas
- **[Workflows](docs/workflows.md)** - Platform workflows including signup, organizations, workspaces, file uploads, and model sharing
- **[Macro Examples](docs/macro-examples.md)** - Placeholder syntax and ready-to-run macro examples for users
- **[Services](docs/services.md)** - Backend services documentation
- **[Technical Details](docs/technical.md)** - Technical implementation details
- **[FC-Worker Upgrade](docs/upgrade.md)** - Upgrade FreeCAD version in FC-Worker
- **[Troubleshooting Guide](docs/troubleshooting.md)** - Common issues and solutions

<!-- ## Important Links -->

<!-- - DEV -->
<!--     - Frontend: http://ec2-54-234-132-150.compute-1.amazonaws.com:8080/ -->
<!--     - Backend API: http://ec2-54-234-132-150.compute-1.amazonaws.com/ -->
<!--     - API docs: http://ec2-54-234-132-150.compute-1.amazonaws.com/docs/ -->
<!-- - Production -->
<!--     - Frontend: https://lens.example.com/ -->
<!--     - Backend API: https://lens-api.example.com/ -->
<!--     - API docs: https://lens-api.example.com/docs/ -->

<!-- ## Deployment -->

<!-- ## Deployment to PROD -->

<!-- 1. Merge code to production branch. -->
<!-- 1. Now, create a zip file of backend and frontend source code. Run following commands: -->
<!--     1. `git fetch origin` -->
<!--     1. `git checkout origin/production` -->
<!--     1. `cd backend` -->
<!--     1. `zip -r ./od-backend.zip .` -->
<!--     1. `cd ../frontend` -->
<!--     1. add the `.env` file that you have -->
<!--     1. `zip -r ./od-frontend.zip .` -->
<!-- 1. Login to AWS dashboard (https://console.aws.amazon.com/console/home). -->
<!-- 1. Open `Elastic Beanstalk` app (https://us-east-1.console.aws.amazon.com/elasticbeanstalk/home?region=us-east-1#/environments) -->
<!-- 1. Deploying backend service (https://lens-api.example.com/). -->
<!--     1. Open `od-backend-prod-app-env` environment. -->
<!--     1. Click on `Upload and deploy` button. -->
<!--     1. This will open a dialog to upload ZIP. -->
<!--     1. Upload `od-backend.zip` file and in Version label put commit hash (i.e  `d7fb86244117efb679edd0bb41bedf230cb2fc19`) -->
<!--     1. This will deploy backend service (https://lens-api.example.com/) -->
<!-- 1. Deploying frontend service (https://lens.example.com/). -->
<!--     1. Open `od-frontend-prod-app-env` environment. -->
<!--     1. Click on `Upload and deploy` button. -->
<!--     1. This will open a dialog to upload ZIP. -->
<!--     1. Upload `od-frontend.zip` file and in Version label put commit hash (i.e  `d7fb86244117efb679edd0bb41bedf230cb2fc19`) -->

<!-- ## Running migration on PROD -->

<!-- 1. Login to AWS dashboard and open EC2 page. -->
<!-- 1. Open `od-backend-prod-app-env` instance page. -->
<!-- 1. Click on Connect to Instance button. -->
<!-- ```bash -->
<!-- [root@ip-172-31-26-128 ~]# docker ps -->
<!-- CONTAINER ID   IMAGE          COMMAND                  CREATED       STATUS       PORTS      NAMES -->
<!-- 9987508aaaa4   9bd321c31a70   "docker-entrypoint.s…"   4 hours ago   Up 4 hours   3030/tcp   vigorous_dirac -->
<!-- [root@ip-172-31-26-128 ~]# docker exec -it 9987508aaaa4 /bin/sh -->
<!-- /app # npm run migration <migration_name> > <migration_name>.logs -->
<!-- /app # exit -->
<!-- [root@ip-172-31-26-128 ~]# exit -->
<!-- ``` -->
