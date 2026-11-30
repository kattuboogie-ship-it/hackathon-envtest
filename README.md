# Taskboard

Team task board with accounts, projects, members and a three-column board.
React + Vite, Express, SQLite.

## Run without Docker

    cd client
    npm ci
    npm run build
    cd ../server
    npm ci
    npm start

Open http://localhost:3000. Run tests with `npm test` in `server`.

Behind HTTPS inspection on Windows, first run `$env:NODE_OPTIONS="--use-system-ca"`.

## Run with Docker

Copy `.env.example` to `.env`, set `JWT_SECRET`, then:

    docker compose up --build

## Notes

Demo-level choices: the login token is kept in localStorage, and there is no password reset.
