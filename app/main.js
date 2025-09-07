const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");
const http = require("http");
const https = require("https");

// ---------------- Core Git helpers ----------------
function createGitDirectory() {
  fs.mkdirSync(path.join(process.cwd(), ".git"), { recursive: true });
  fs.mkdirSync(path.join(process.cwd(), ".git", "objects"), { recursive: true });
  fs.mkdirSync(path.join(process.cwd(), ".git", "refs"), { recursive: true });
  fs.writeFileSync(path.join(process.cwd(), ".git", "HEAD"), "ref: refs/heads/master\n");
  console.log("Initialized git directory");
}

function hashObject(content, type, write) {
  const header = `${type} ${content.length}\0`;
  const store = Buffer.concat([Buffer.from(header), content]);
  const hash = crypto.createHash("sha1").update(store).digest("hex");

  if (write) {
    const compressed = zlib.deflateSync(store);
    const dir = path.join(process.cwd(), ".git", "objects", hash.slice(0, 2));
    const file = path.join(dir, hash.slice(2));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, compressed);
  }
  return hash;
}

function readObject(hash) {
  const dir = path.join(process.cwd(), ".git", "objects", hash.slice(0, 2));
  const file = path.join(dir, hash.slice(2));
  const compressed = fs.readFileSync(file);
  const decompressed = zlib.inflateSync(compressed);

  const nullIndex = decompressed.indexOf(0);
  const header = decompressed.slice(0, nullIndex).toString();
  const [type, sizeStr] = header.split(" ");
  const size = parseInt(sizeStr, 10);
  const content = decompressed.slice(nullIndex + 1);

  return { type, size, content };
}

// ---------------- Tree & Commit ----------------
function writeTree(dirPath) {
  let entries = [];

  for (let entry of fs.readdirSync(dirPath)) {
    if (entry === ".git") continue;
    const fullPath = path.join(dirPath, entry);
    const stat = fs.statSync(fullPath);

    if (stat.isDirectory()) {
      const treeHash = writeTree(fullPath);
      entries.push({ mode: "40000", name: entry, hash: treeHash });
    } else {
      const content = fs.readFileSync(fullPath);
      const blobHash = hashObject(content, "blob", true);
      entries.push({ mode: "100644", name: entry, hash: blobHash });
    }
  }

  let treeContent = Buffer.alloc(0);
  for (let e of entries) {
    const entryHeader = Buffer.from(`${e.mode} ${e.name}\0`);
    const shaBytes = Buffer.from(e.hash, "hex");
    treeContent = Buffer.concat([treeContent, entryHeader, shaBytes]);
  }
  return hashObject(treeContent, "tree", true);
}

function commitTree(treeHash, parentHash, message) {
  let commit = `tree ${treeHash}\n`;
  if (parentHash) commit += `parent ${parentHash}\n`;
  commit += `author You <you@example.com> 0 +0000\n`;
  commit += `committer You <you@example.com> 0 +0000\n\n`;
  commit += message + "\n";
  const hash = hashObject(Buffer.from(commit), "commit", true);
  console.log(hash);
  return hash;
}

// ---------------- Clone (MG6) ----------------
function parseDiscoveryResponse(buf) {
  let pos = 0;
  let refs = {};
  while (pos < buf.length) {
    if (pos + 4 > buf.length) break;
    const lenHex = buf.toString("ascii", pos, pos + 4);
    const length = parseInt(lenHex, 16);
    pos += 4;
    if (length === 0) break;
    if (length < 4 || pos + (length - 4) > buf.length) break;

    const line = buf.toString("utf8", pos, pos + length - 4);
    pos += length - 4;
    if (line.startsWith("#")) continue;

    const [sha, rest] = line.split(" ", 2);
    if (!sha || !rest) continue;
    const refName = rest.split("\0")[0];
    refs[refName] = sha;
  }
  return refs;
}

function inflateObject(data, start) {
  for (let end = start + 1; end <= data.length; end++) {
    try {
      const slice = data.slice(start, end);
      const inflated = zlib.inflateRawSync(slice);
      return { inflated, consumed: end - start };
    } catch {}
  }
  throw new Error("Could not inflate object");
}

function parsePackAndWriteObjects(packBuf, gitDir) {
  const signature = packBuf.toString("utf8", 0, 4);
  if (signature !== "PACK") throw new Error("Not a PACK file");

  const numObjects = packBuf.readUInt32BE(8);
  let offset = 12;
  for (let i = 0; i < numObjects; i++) {
    let c = packBuf[offset++];
    let type = (c >> 4) & 7;
    let size = c & 0xf;
    let shift = 4;
    while (c & 0x80) {
      c = packBuf[offset++];
      size |= (c & 0x7f) << shift;
      shift += 7;
    }

    const { inflated, consumed } = inflateObject(packBuf, offset);
    offset += consumed;

    const typeName =
      type === 1 ? "commit" :
      type === 2 ? "tree" :
      type === 3 ? "blob" :
      type === 4 ? "tag" : "unknown";

    const header = Buffer.from(`${typeName} ${inflated.length}\0`);
    const store = Buffer.concat([header, inflated]);
    const hash = crypto.createHash("sha1").update(store).digest("hex");

    const dir = path.join(gitDir, "objects", hash.slice(0, 2));
    const file = path.join(dir, hash.slice(2));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, zlib.deflateSync(store));

    console.log(`Wrote object ${hash} (${typeName})`);
  }
}

async function runClone(repoUrl, targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  const gitDir = path.join(targetDir, ".git");
  fs.mkdirSync(path.join(gitDir, "objects"), { recursive: true });
  fs.mkdirSync(path.join(gitDir, "refs"), { recursive: true });
  fs.writeFileSync(path.join(gitDir, "HEAD"), "ref: refs/heads/master\n");
  console.log("Initialized git directory");

  const url = new URL(repoUrl);
  const client = url.protocol === "https:" ? https : http;

  // Discovery
  const discoveryPath = url.pathname + "/info/refs?service=git-upload-pack";
  const discoveryBuf = await new Promise((resolve, reject) => {
    const req = client.get({ hostname: url.hostname, path: discoveryPath, port: url.port || 443 }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve(Buffer.concat(chunks)));
    });
    req.on("error", reject);
  });

  const refs = parseDiscoveryResponse(discoveryBuf);
  if (Object.keys(refs).length === 0) {
    console.error("No refs found in discovery response");
    process.exit(1);
  }
  const wantSha = refs["refs/heads/master"] || Object.values(refs)[0];
  console.log(`Wanting commit ${wantSha}`);

  // Fetch
  const bodyLines = [
    `0032want ${wantSha} multi_ack_detailed side-band-64k thin-pack ofs-delta agent=git/2.30.0\n`,
    "00000009done\n"
  ];
  const body = Buffer.from(bodyLines.join(""), "utf8");

  const packBuf = await new Promise((resolve, reject) => {
    const req = client.request(
      {
        hostname: url.hostname,
        path: url.pathname + "/git-upload-pack",
        method: "POST",
        port: url.port || 443,
        headers: { "Content-Type": "application/x-git-upload-pack-request" }
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve(Buffer.concat(chunks)));
      }
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });

  const packStart = packBuf.indexOf("PACK");
  if (packStart === -1) {
    console.error("No PACK found in response. Server reply:");
    console.error(packBuf.toString("utf8"));
    process.exit(1);
  }

  const packData = packBuf.slice(packStart);
  const packFile = path.join(gitDir, "objects", "pack", "pack.pack");
  fs.mkdirSync(path.dirname(packFile), { recursive: true });
  fs.writeFileSync(packFile, packData);
  console.log(`Saved raw pack to ${packFile}`);

  parsePackAndWriteObjects(packData, gitDir);
}

// ---------------- CLI ----------------
(async () => {
  const command = process.argv[2];

  switch (command) {
    case "init":
      createGitDirectory();
      break;

    case "hash-object":
      if (process.argv[3] !== "-w") {
        console.error("Use format : hash-object -w <file>");
        break;
      }
      const filePath = process.argv[4];
      const content = fs.readFileSync(filePath);
      console.log(hashObject(content, "blob", true));
      break;

    case "cat-file":
      if (process.argv[3] !== "-p") {
        console.error("Usage: git cat-file -p <hash>");
        break;
      }
      const obj = readObject(process.argv[4]);
      if (obj.type === "blob") process.stdout.write(obj.content);
      else console.log(obj);
      break;

    case "ls-tree":
      if (process.argv[3] !== "--name-only") {
        console.error("Usage: git ls-tree --name-only <hash>");
        break;
      }
      const treeObj = readObject(process.argv[4]);
      if (treeObj.type !== "tree") {
        console.error("hash provided is not of a tree");
        break;
      }
      let i = 0;
      while (i < treeObj.content.length) {
        let spaceIndex = treeObj.content.indexOf(0x20, i);
        i = spaceIndex + 1;
        let nullIndex = treeObj.content.indexOf(0x00, i);
        let filename = treeObj.content.slice(i, nullIndex).toString();
        i = nullIndex + 1 + 20;
        console.log(filename);
      }
      break;

    case "write-tree":
      console.log(writeTree(process.cwd()));
      break;

    case "commit-tree":
      const treeHash = process.argv[3];
      const parentIdx = process.argv.indexOf("-p");
      const msgIdx = process.argv.indexOf("-m");
      const parentHash = parentIdx !== -1 ? process.argv[parentIdx + 1] : null;
      const message = msgIdx !== -1 ? process.argv[msgIdx + 1] : "commit";
      commitTree(treeHash, parentHash, message);
      break;

    case "clone":
      await runClone(process.argv[3], process.argv[4]);
      break;

    default:
      throw new Error(`Unknown command ${command}`);
  }
})();
