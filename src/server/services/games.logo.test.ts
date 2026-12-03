import { beforeEach, describe, expect, test } from "vitest";
import { run } from "@/server/db";
import { hasTestDb, resetDb } from "@/test/db";
import { listPlayableProducts } from "./games";

describe.skipIf(!hasTestDb)("game provider logos on MariaDB", () => {
  beforeEach(resetDb);

  test("the lobby returns the logo and icon staff uploaded", async () => {
    await run("INSERT INTO game_products (product_id, name, grp, games, logo, icon) VALUES ('PGSOFT', 'PG Soft', 'slot', 1, 'game-abc.webp', 'icon-pgsoft-0a1b2c3d.webp')");
    expect(await listPlayableProducts()).toMatchObject([{ product_id: "PGSOFT", logo: "game-abc.webp", icon: "icon-pgsoft-0a1b2c3d.webp" }]);
  });
});
