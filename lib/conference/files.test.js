import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Files of an erased person: a row leaves the list only when storage has let go of the file.

const root = new URL("../../", import.meta.url);
const mocks = { "@/lib/supabase/admin": `data:text/javascript,${encodeURIComponent("export const adminClient=()=>globalThis.__files;")}` };
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { removeErasedFiles } = await import("./files.js");

function world(queue, stored, broken = []) {
  const w = { queue, stored: new Set(stored) };
  globalThis.__files = {
    from: () => ({
      select: () => ({ order: () => ({ limit: async () => ({ data: [...w.queue], error: null }) }) }),
      delete: () => ({ eq: async (_, id) => ((w.queue = w.queue.filter((r) => r.id !== id)), { data: null, error: null }) }),
    }),
    storage: {
      from: (bucket) => ({
        list: async (folder) => ({ data: [{ id: null, name: "older" }, ...[...w.stored].filter((s) => s.startsWith(`${bucket}:${folder}/`)).map((s) => ({ id: s, name: s.split("/").at(-1) }))], error: null }),
        remove: async (paths) => {
          if (broken.includes(bucket)) return { data: null, error: { message: "storage is down" } };
          paths.forEach((path) => w.stored.delete(`${bucket}:${path}`));
          return { data: [], error: null };
        },
      }),
    },
  };
  return w;
}

test("a file goes by its path and pictures go by their folder; nobody else's are touched", async () => {
  const w = world(
    [{ id: 1, bucket: "conference-files", path: "p/r1/a-slides.pdf" }, { id: 2, bucket: "products", path: "conference/r1/" }, { id: 3, bucket: "products", path: "conference/empty/" }],
    ["conference-files:p/r1/a-slides.pdf", "conference-files:p/r2/b.pdf", "products:conference/r1/1.jpg", "products:conference/r1/2.jpg", "products:conference/r12/1.jpg"],
  );
  assert.deepEqual(await removeErasedFiles(), { ok: true, removed: 3 });
  assert.deepEqual([...w.stored], ["conference-files:p/r2/b.pdf", "products:conference/r12/1.jpg"]);
  assert.deepEqual(w.queue, []);
});

test("a file storage couldn't delete stays on the list, and the run says so", async () => {
  const w = world([{ id: 1, bucket: "conference-files", path: "p/r1/a.pdf" }, { id: 2, bucket: "products", path: "conference/r1/" }], ["conference-files:p/r1/a.pdf", "products:conference/r1/1.jpg"], ["conference-files"]);
  assert.deepEqual(await removeErasedFiles(), { ok: false, error: "storage is down", removed: 1 });
  assert.deepEqual(w.queue.map((r) => r.id), [1]);
});
