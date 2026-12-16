/**
 * Project-side view of product grants, for project settings: which products
 * are connected to a project, and revoking one. Authorization happens in the
 * GraphQL plugin (Warden, on the project); these only read and write rows
 */

import { asc, eq } from "drizzle-orm";

import { dbPool } from "lib/db/db";
import { columns, productProjectGrant } from "lib/db/schema";
import { firstPartyProduct } from "lib/products/registry";

/** A connected product as project settings shows it */
export interface ProjectProductGrantInfo {
  id: string;
  product: string;
  productName: string;
  columnTitle: string | null;
  createdAt: string;
}

/** Products connected to a project, oldest first */
export const listProjectProductGrants = async (
  projectId: string,
): Promise<ProjectProductGrantInfo[]> => {
  const rows = await dbPool
    .select({
      id: productProjectGrant.id,
      product: productProjectGrant.product,
      columnTitle: columns.title,
      createdAt: productProjectGrant.createdAt,
    })
    .from(productProjectGrant)
    .leftJoin(columns, eq(columns.id, productProjectGrant.columnId))
    .where(eq(productProjectGrant.projectId, projectId))
    .orderBy(asc(productProjectGrant.createdAt));

  return rows.map((row) => ({
    ...row,
    productName: firstPartyProduct(row.product)?.name ?? row.product,
  }));
};

/** The project a grant belongs to, or null when there is no such grant */
export const productGrantProjectId = async (
  id: string,
): Promise<string | null> => {
  const [row] = await dbPool
    .select({ projectId: productProjectGrant.projectId })
    .from(productProjectGrant)
    .where(eq(productProjectGrant.id, id));
  return row?.projectId ?? null;
};

/** Revoke a grant. Returns whether one was removed */
export const revokeProjectProductGrant = async (
  id: string,
): Promise<boolean> => {
  const rows = await dbPool
    .delete(productProjectGrant)
    .where(eq(productProjectGrant.id, id))
    .returning({ id: productProjectGrant.id });
  return rows.length > 0;
};
