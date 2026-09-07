import { ListObjectsV2Command, DeleteObjectsCommand } from "@aws-sdk/client-s3";
import { loadAlbums } from "./lib/albums.ts";
import { openBucket } from "./lib/r2.ts";

/**
 * Deletes R2 prefixes that no album in `albums/` claims any more.
 *
 * An album claims a prefix through `store:`, or through its folder name when it
 * says nothing; anything else in the bucket is left over from a rename or a
 * deletion, and this is the broom for it. It refuses to touch a prefix holding any
 * file that exists nowhere else, which is what keeps a mistyped rename from
 * deleting the only copy of a picture.
 *
 * Dry run by default. `mise run prune -- --apply` does it.
 */

const APPLY = process.argv.includes("--apply");
const { client, name } = openBucket();

async function listAll(): Promise<string[]> {
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const out = await client.send(
      new ListObjectsV2Command({ Bucket: name, ContinuationToken: token }),
    );
    for (const o of out.Contents ?? []) if (o.Key) keys.push(o.Key);
    token = out.IsTruncated === true ? out.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

// What the albums claim, which is `store:` where one is set and the folder name
// everywhere else. Reading the folder names instead would call a renamed album's
// own media stale the moment it pinned a store.
const live = new Set(loadAlbums().map((album) => album.store));

const keys = await listAll();
const byPrefix = new Map<string, string[]>();
for (const k of keys) {
  const parts = k.split("/");
  if (parts[0] !== "albums" || parts.length < 3) continue;
  const prefix = parts[1] ?? "";
  const list = byPrefix.get(prefix) ?? [];
  list.push(parts.slice(2).join("/"));
  byPrefix.set(prefix, list);
}

// Every filename that any live album still holds. A stale prefix is only safe to
// drop when nothing under it is the last copy of that file.
const liveFiles = new Set<string>();
for (const [prefix, files] of byPrefix) {
  if (live.has(prefix)) for (const f of files) liveFiles.add(f);
}

const stale: string[] = [];
console.log(`bucket ${name}: ${keys.length} objects, ${byPrefix.size} prefixes\n`);
for (const [prefix, files] of [...byPrefix].sort()) {
  if (live.has(prefix)) {
    console.log(`  keep    ${String(files.length).padStart(3)}  albums/${prefix}/`);
    continue;
  }
  const orphaned = files.filter((f) => !liveFiles.has(f));
  if (orphaned.length > 0) {
    console.log(
      `  REFUSE  ${String(files.length).padStart(3)}  albums/${prefix}/  — ${orphaned.length} file(s) exist nowhere else`,
    );
    for (const f of orphaned.slice(0, 3)) console.log(`            ${f}`);
    continue;
  }
  console.log(
    `  stale   ${String(files.length).padStart(3)}  albums/${prefix}/  — every file also lives under a current album`,
  );
  stale.push(prefix);
}

if (!APPLY) {
  console.log(
    `\ndry run. ${stale.length} prefix(es) would be deleted. Pass --apply to do it.`,
  );
} else {
  for (const prefix of stale) {
    const objs = (byPrefix.get(prefix) ?? []).map((f) => ({
      Key: `albums/${prefix}/${f}`,
    }));
    for (let i = 0; i < objs.length; i += 1000) {
      await client.send(
        new DeleteObjectsCommand({
          Bucket: name,
          Delete: { Objects: objs.slice(i, i + 1000) },
        }),
      );
    }
    console.log(`  deleted albums/${prefix}/ (${objs.length})`);
  }
}
