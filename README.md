# 🌙 Runa API

Runa is a project management platform.

## Local Development

First, `cp .env.local.template .env.local` and fill in the values. Then, generate TLS certificates by running `bun src/scripts/generateTlsCert.ts`.

### Building and Running

Install dependencies:

```sh
bun install
```

Setup the database (only required once, to create the database):

```sh
bun db:setup
```

Run database migrations:

```sh
bun db:migrate
```

Run the dev server:

```sh
bun run dev
```

## MCP Server

Runa's MCP server is a separate service, [runa-mcp](https://github.com/omnidotdev/runa-mcp), hosted at `https://mcp.runa.omni.dev/mcp`. It forwards each request's credential to this API, so a workspace API token (`runa_...`) or a browser sign-in acts here with its own scopes and permissions. Gatekeeper JWTs must name this API's audience (`GATEKEEPER_AUDIENCE`, default `https://api.runa.omni.dev`), and opaque tokens must come from one of Runa's sign-in clients (`AUTH_CLIENT_IDS`). The MCP server's audience (`GATEKEEPER_MCP_AUDIENCE`, default `https://mcp.runa.omni.dev`) is accepted only on GraphQL requests runa-mcp forwards with its service key (`x-runa-mcp-key`, matching `RUNA_MCP_SERVICE_KEY`), so a sign-in made for the MCP server cannot call this API directly. `GATEKEEPER_AUDIENCE_MODE=log` (the default) still accepts and logs a token refused only by these rules; `enforce` refuses it. A JWT naming neither this API nor the MCP server is refused on GraphQL in both modes.

A workspace API token acts as the admin who created it, but only inside the workspace it was issued for. It stops working when that admin leaves the workspace, when their account is deleted, or when the workspace is deleted.

## License

The code in this repository is licensed under Apache 2.0, &copy; [Omni LLC](https://omni.dev). See [LICENSE.md](LICENSE.md) for more information.
