import { beforeEach, describe, expect, test, vi } from "vitest";
import { run } from "@/server/db";
import { hasTestDb, resetDb } from "@/test/db";
import { listPlayableProducts, syncCatalog } from "./games";

vi.mock("@/server/amb", async (original) => ({
  ...(await original<typeof import("@/server/amb")>()),
  ambProducts: async () => ["PGSOFT"],
  ambGames: async () => [{ code: "g1", name: "Game 1", type: "SLOT" }],
}));

describe.skipIf(!hasTestDb)("game provider logos on MariaDB", () => {
  beforeEach(resetDb);

  test("a catalog sync keeps the logo staff uploaded, and the lobby returns it", async () => {
    await syncCatalog(1_000);
    expect(await listPlayableProducts()).toMatchObject([{ product_id: "PGSOFT", logo: null }]);
    await run("UPDATE game_products SET logo = ? WHERE product_id = ?", "game-abc.webp", "PGSOFT");
    await syncCatalog(2_000);
    expect(await listPlayableProducts()).toMatchObject([{ product_id: "PGSOFT", logo: "game-abc.webp" }]);
  });
});
