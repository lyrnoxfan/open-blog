import { parseHiddenList } from "./_hidden-list.js";
import { articlePath, github, resolveBranch, utf8Base64 } from "./_github.js";

const LIST_PATH = "src/data/guest-hidden.json";
const conflict = () =>
  Object.assign(new Error("文章或分支已更新，请重新载入后核对"), {
    status: 409,
  });

// Only the final, non-forced ref update publishes anything. All reads use one
// immutable commit, so content, visibility and rename have no public middle state.
export async function writeArticle(context, body) {
  const targetBranch = await resolveBranch(context);
  const ref = await github(
    context,
    `/git/ref/heads/${encodeURIComponent(targetBranch)}`
  );
  const head = ref.object.sha;
  const commit = await github(context, `/git/commits/${head}`);
  const tree = await github(
    context,
    `/git/trees/${commit.tree.sha}?recursive=1`
  );
  if (tree.truncated || !Array.isArray(tree.tree))
    throw new Error("仓库树不完整，未提交");
  const blobs = new Map(
    tree.tree
      .filter(item => item.type === "blob")
      .map(item => [item.path, item.sha])
  );
  const path = articlePath(body.slug);
  const source = body.from == null ? null : articlePath(body.from);
  if (body.sha ? blobs.get(path) !== body.sha : blobs.has(path))
    throw conflict();
  if (source && (source === path || blobs.get(source) !== body.fromSha))
    throw conflict();

  let hidden;
  const entries = [];
  if (typeof body.hidden === "boolean" || source) {
    const listSha = blobs.get(LIST_PATH);
    let current = [];
    if (listSha) {
      const file = await github(context, `/git/blobs/${listSha}`);
      current = parseHiddenList(utf8Base64(file.content));
    }
    const set = new Set(current);
    const slug = path.slice("src/data/blog/".length, -3);
    const oldSlug = source?.slice("src/data/blog/".length, -3);
    const want =
      typeof body.hidden === "boolean" ? body.hidden : set.has(oldSlug);
    if (oldSlug) set.delete(oldSlug);
    if (want) set.add(slug);
    else set.delete(slug);
    hidden = [...set].sort((a, b) => a.localeCompare(b, "zh-CN"));
    if (
      JSON.stringify([...current].sort()) !== JSON.stringify([...hidden].sort())
    ) {
      entries.push({
        path: LIST_PATH,
        mode: "100644",
        type: "blob",
        content: `${JSON.stringify({ hidden }, null, 2)}\n`,
      });
    }
  }
  const blob = await github(context, "/git/blobs", {
    method: "POST",
    body: JSON.stringify({ content: body.content, encoding: "utf-8" }),
  });
  entries.push({ path, mode: "100644", type: "blob", sha: blob.sha });
  if (source)
    entries.push({ path: source, mode: "100644", type: "blob", sha: null });
  const nextTree = await github(context, "/git/trees", {
    method: "POST",
    body: JSON.stringify({ base_tree: commit.tree.sha, tree: entries }),
  });
  const nextCommit = await github(context, "/git/commits", {
    method: "POST",
    body: JSON.stringify({
      message: `${source ? "Rename" : body.sha ? "Update" : "Create"} post: ${body.slug}`,
      tree: nextTree.sha,
      parents: [head],
    }),
  });
  // Never force or retry against a newer head: that would discard the user's
  // concurrency baseline. A concurrent commit is surfaced as 409.
  await github(context, `/git/refs/heads/${encodeURIComponent(targetBranch)}`, {
    method: "PATCH",
    body: JSON.stringify({ sha: nextCommit.sha, force: false }),
  });
  return {
    ok: true,
    sha: blob.sha,
    commit: nextCommit.html_url,
    ...(hidden ? { hidden } : {}),
  };
}

// 删除文章与清理访客隐藏名单放在同一个 commit 里：
// 否则 slug 残留在 guest-hidden.json，以后新建同名文章会被悄悄对访客隐藏。
export async function deleteArticle(context, body) {
  const targetBranch = await resolveBranch(context);
  const ref = await github(
    context,
    `/git/ref/heads/${encodeURIComponent(targetBranch)}`
  );
  const head = ref.object.sha;
  const commit = await github(context, `/git/commits/${head}`);
  const tree = await github(
    context,
    `/git/trees/${commit.tree.sha}?recursive=1`
  );
  if (tree.truncated || !Array.isArray(tree.tree))
    throw new Error("仓库树不完整，未提交");
  const blobs = new Map(
    tree.tree
      .filter(item => item.type === "blob")
      .map(item => [item.path, item.sha])
  );
  const path = articlePath(body.slug);
  if (!blobs.has(path) || blobs.get(path) !== body.sha) throw conflict();
  const slug = path.slice("src/data/blog/".length, -3);
  const entries = [{ path, mode: "100644", type: "blob", sha: null }];
  let hidden;
  const listSha = blobs.get(LIST_PATH);
  if (listSha) {
    const file = await github(context, `/git/blobs/${listSha}`);
    const current = parseHiddenList(utf8Base64(file.content));
    hidden = current.filter(v => v !== slug);
    if (hidden.length !== current.length) {
      entries.push({
        path: LIST_PATH,
        mode: "100644",
        type: "blob",
        content: `${JSON.stringify({ hidden }, null, 2)}\n`,
      });
    }
  }
  const nextTree = await github(context, "/git/trees", {
    method: "POST",
    body: JSON.stringify({ base_tree: commit.tree.sha, tree: entries }),
  });
  const nextCommit = await github(context, "/git/commits", {
    method: "POST",
    body: JSON.stringify({
      message: `Delete post: ${body.slug}`,
      tree: nextTree.sha,
      parents: [head],
    }),
  });
  await github(context, `/git/refs/heads/${encodeURIComponent(targetBranch)}`, {
    method: "PATCH",
    body: JSON.stringify({ sha: nextCommit.sha, force: false }),
  });
  return {
    ok: true,
    commit: nextCommit.html_url,
    ...(hidden ? { hidden } : {}),
  };
}
