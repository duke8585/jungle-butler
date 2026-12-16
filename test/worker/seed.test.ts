import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { fakeD1 } from "./fakes";

describe("demo seed", () => {
  const seed = readFileSync(resolve(import.meta.dirname, "../../seed/seed.sql"), "utf8");
  const counts = (sqlite: ReturnType<typeof fakeD1>["sqlite"]) =>
    sqlite
      .prepare(
        "SELECT (SELECT count(*) FROM rooms) AS rooms, (SELECT count(*) FROM plants) AS plants, (SELECT count(*) FROM tasks) AS tasks, (SELECT count(*) FROM events) AS events",
      )
      .get();

  // INSERT OR IGNORE drops a row that breaks a constraint without an error, so count them.
  it("loads the whole household on the current schema, with no history", () => {
    const { sqlite } = fakeD1(resolve(import.meta.dirname, "../../migrations"));
    sqlite.exec(seed);
    expect(counts(sqlite)).toEqual({ rooms: 6, plants: 6, tasks: 7, events: 0 });
    expect(sqlite.prepare("SELECT timezone FROM settings").get()).toEqual({ timezone: "Europe/Berlin" });
  });

  it("changes nothing when run again", () => {
    const { sqlite } = fakeD1(resolve(import.meta.dirname, "../../migrations"));
    sqlite.exec(seed);
    const dump = () =>
      JSON.stringify(sqlite.prepare("SELECT * FROM tasks ORDER BY id").all()) + JSON.stringify(sqlite.prepare("SELECT * FROM rooms ORDER BY id").all());
    const before = dump();
    sqlite.exec(seed);
    expect(dump()).toBe(before);
    expect(counts(sqlite)).toEqual({ rooms: 6, plants: 6, tasks: 7, events: 0 });
  });
});
