import { Elysia, t } from "elysia";

import { checkExportAuth, isUuid } from "lib/accountExport/accountExportAuth";
import {
  exportDocumentChunks,
  findProfile,
} from "lib/accountExport/buildAccountExport";
import { accountExportServiceKey } from "lib/config/env.config";

import type { ExportProfile } from "lib/accountExport/buildAccountExport";
import type { dbPool } from "lib/db/db";

interface AccountExportDeps {
  db?: typeof dbPool;
  /** The configured service key, read on every request */
  serviceKey?: () => string | undefined;
}

/**
 * Stream text pieces as a response body. A failure part way through errors
 * the stream, so the caller sees a broken transfer (and invalid JSON), never a
 * document that merely looks complete
 */
const streamChunks = (chunks: AsyncGenerator<string>) => {
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await chunks.next();
        if (done) controller.close();
        else controller.enqueue(encoder.encode(value));
      } catch (error) {
        console.error("[account export] export failed mid-stream:", error);
        controller.error(new Error("Account export failed"));
      }
    },
    async cancel() {
      await chunks.return(undefined);
    },
  });
};

/**
 * Runa data for a person's "Download your data" archive.
 * `GET /account-export/:userId?personalWorkspaceId=<organizationId>`
 *
 * Called only by Gatekeeper, which builds the archive in the background and
 * has already authenticated the person. Authenticated with
 * `Authorization: Bearer <ACCOUNT_EXPORT_SERVICE_KEY>`, a key only Gatekeeper
 * holds: no user session, JWT, or workspace API token is accepted (a person
 * cannot call this for themself, let alone for anyone else), and with the key
 * unset every call is refused.
 *
 * Returns the person's own records (profile, preferences, assignments, and
 * what they wrote in any workspace) and, when given, everything their
 * personal workspace holds (see buildAccountExport), streamed as one JSON
 * document
 */
export const createAccountExportRoutes = ({
  db,
  serviceKey = accountExportServiceKey,
}: AccountExportDeps = {}) =>
  new Elysia({ name: "account-export" }).get(
    "/account-export/:userId",
    async ({ params, query, headers, set }) => {
      const auth = checkExportAuth(headers.authorization, serviceKey());

      if (auth === "unconfigured") {
        console.error(
          "[account export] refused: ACCOUNT_EXPORT_SERVICE_KEY is not set",
        );
        set.status = 503;
        return { error: "Account export is unavailable" };
      }

      if (auth !== "ok") {
        set.status = 401;
        return { error: "Unauthorized" };
      }

      const { userId } = params;
      const { personalWorkspaceId } = query;

      if (
        !isUuid(userId) ||
        (personalWorkspaceId !== undefined && !isUuid(personalWorkspaceId))
      ) {
        set.status = 400;
        return { error: "Invalid user or workspace id" };
      }

      let profile: ExportProfile | null;
      try {
        profile = await findProfile(userId, db);
      } catch (error) {
        console.error("[account export] export failed:", error);
        set.status = 500;
        return { error: "Account export failed, try again later" };
      }

      // No Content-Length: the body is written as it is read
      return new Response(
        streamChunks(
          exportDocumentChunks({ userId, profile, personalWorkspaceId, db }),
        ),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          },
        },
      );
    },
    {
      params: t.Object({ userId: t.String() }),
      query: t.Object({ personalWorkspaceId: t.Optional(t.String()) }),
    },
  );

const accountExportRoutes = createAccountExportRoutes();

export default accountExportRoutes;
