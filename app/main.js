const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");
const https = require("https");

console.error("Logs from your program will appear here!");

const command = process.argv[2];

switch (command) {
  case "init":
    createGitDirectory();
    break;

  case "hash-object":
    if (process.argv[3] !== "-w") {
      console.error("Use format : hash-object -w <file>");
    }
    const filePath = process.argv[4];
    const content = fs.readFileSync(filePath);
    var hashobj = hashobject(content, "blob", true);
    console.log(hashobj);
    break;

  case "cat-file":
    if (process.argv[3] !== "-p") {
      console.error("Usage: git cat-file -p hash");
    }
    let hashtoread = process.argv[4];
    var obj = readobject(hashtoread);
    if (obj.type === "blob") {
      process.stdout.write(obj.content);
    } else {
      console.log(obj);
    }
    break;

  case "ls-tree":
    let option = process.argv[3];
    if (option !== "--name-only") {
      console.error("Usage: git ls-tree --name-only <hash>");
      process.exit(1);
    }

    let tree_sha = process.argv[4];
    var obj = readobject(tree_sha);

    if (obj.type !== "tree") {
      console.error("hash provided is not of a tree");
      process.exit(1);
    }

    let i = 0;
    while (i < obj.content.length) {
      let spaceIndex = obj.content.indexOf(0x20, i);
      let mode = obj.content.slice(i, spaceIndex).toString();
      i = spaceIndex + 1;

      let nullIndex = obj.content.indexOf(0x00, i);
      let filename = obj.content.slice(i, nullIndex).toString();
      i = nullIndex + 1;

      let shaBytes = obj.content.slice(i, i + 20);
      let sha = shaBytes.toString("hex");
      i += 20;

      console.log(filename);
    }
    break;

  case "write-tree":
    const treeHash = writeTree(process.cwd());
    console.log(treeHash);
    break;

  case "commit-tree":
    const tree = process.argv[3];
    const parentIndex = process.argv.indexOf("-p");
    const parent = parentIndex !== -1 ? process.argv[parentIndex + 1] : null;
    const messageIndex = process.argv.indexOf("-m");
    const message = messageIndex !== -1 ? process.argv[messageIndex + 1] : "";
    const commitHash = commitTree(tree, parent, message);
    console.log(commitHash);
    break;

  case "clone":
    const repoUrl = process.argv[3];
    const targetDir = process.argv[4];
    runClone(repoUrl, targetDir);
    break;

  default:
    throw new Error(`Unknown command ${command}`);
}

// -------- git init ----------
function createGitDirectory() {
  fs.mkdirSync(path.join(process.cwd(), ".git"), { recursive: true });
  fs.mkdirSync(path.join(process.cwd(), ".git", "objects"), { recursive: true });
  fs.mkdirSync(path.join(process.cwd(), ".git", "refs"), { recursive: true });
  fs.writeFileSync(
    path.join(process.cwd(), ".git", "HEAD"),
    "ref: refs/heads/main\n"
  );
  console.log("Initialized git directory");
}

// -------- hash-object ----------
function hashobject(content, type, write) {
  const header = `${type} ${content.length}\0`;
  const store = Buffer.concat([Buffer.from(header), content]);

  const hash = crypto.createHash("sha1").update(store).digest("hex");

  if (write) {
    const compressed = zlib.deflateSync(store);

    const dir = path.join(
      process.cwd(),
      ".git",
      "objects",
      hash.slice(0, 2)
    );
    const file = path.join(dir, hash.slice(2));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, compressed);
  }

  return hash;
}

// -------- read-object ----------
function readobject(hash) {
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

// -------- write-tree ----------
function writeTree(dirPath) {
  let entries = [];

  for (let entry of fs.readdirSync(dirPath)) {
    if (entry === ".git") continue;

    const fullPath = path.join(dirPath, entry);
    const stat = fs.statSync(fullPath);

    if (stat.isDirectory()) {
      const treeHash = writeTree(fullPath);
      entries.push({
        mode: "40000",
        name: entry,
        hash: treeHash,
      });
    } else {
      const content = fs.readFileSync(fullPath);
      const blobHash = hashobject(content, "blob", true);

      entries.push({
        mode: "100644",
        name: entry,
        hash: blobHash,
      });
    }
  }

  let treeContent = Buffer.alloc(0);
  for (let e of entries) {
    const entryHeader = Buffer.from(`${e.mode} ${e.name}\0`);
    const shaBytes = Buffer.from(e.hash, "hex");
    treeContent = Buffer.concat([treeContent, entryHeader, shaBytes]);
  }

  const treeHash = hashobject(treeContent, "tree", true);
  return treeHash;
}

// -------- commit-tree ----------
function commitTree(tree, parent, message) {
  let content = `tree ${tree}\n`;
  if (parent) {
    content += `parent ${parent}\n`;
  }
  content += `author You <you@example.com> 0 +0000\n`;
  content += `committer You <you@example.com> 0 +0000\n\n`;
  content += message + "\n";

  return hashobject(Buffer.from(content), "commit", true);
}

// -------- CLONE ----------
function runClone(repoUrl, targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  process.chdir(targetDir);
  createGitDirectory();

  const repoPath = repoUrl.replace("https://github.com/", "");
  const host = "github.com";

  const requestData = `0032git-upload-pack /${repoPath}\0host=${host}\0`;
  const options = {
    hostname: host,
    port: 443,
    path: `/${repoPath}.git/git-upload-pack`,
    method: "POST",
    headers: {
      "Content-Type": "application/x-git-upload-pack-request",
      "Content-Length": requestData.length,
    },
  };

  const req = https.request(options, (res) => {
    let chunks = [];
    res.on("data", (chunk) => chunks.push(chunk));
    res.on("end", () => {
      const response = Buffer.concat(chunks);

      const packIndex = response.indexOf("PACK");
      if (packIndex === -1) {
        console.error("No PACK found in response. Server reply:");
        console.error(response.toString());
        process.exit(1);
      }

      const packBuf = response.slice(packIndex);
      const packDir = path.join(process.cwd(), ".git", "objects", "pack");
      fs.mkdirSync(packDir, { recursive: true });
      const packFile = path.join(packDir, `packed-${crypto.randomBytes(20).toString("hex")}.pack`);
      fs.writeFileSync(packFile, packBuf);

      console.error(`Saved raw pack to ${packFile}`);

      try {
        parsePackAndWriteObjects(packBuf);
      } catch (err) {
        console.error("clone failed:", err);
        process.exit(1);
      }
    });
  });

  req.write(requestData);
  req.end();
}

// -------- PACKFILE PARSER --------
function inflateObject(data, start) {
  for (let end = start + 1; end <= data.length; end++) {
    try {
      const slice = data.slice(start, end);
      const inflated = zlib.inflateRawSync(slice);
      return { inflated, consumed: end - start };
    } catch (e) {
      // keep extending slice
    }
  }
  throw new Error("Could not inflate object");
}

function parsePackAndWriteObjects(packBuf) {
  const signature = packBuf.slice(0, 4).toString();
  if (signature !== "PACK") throw new Error("Not a pack file");
  const version = packBuf.readUInt32BE(4);
  const numObjects = packBuf.readUInt32BE(8);

  console.error(`PACK version ${version} with ${numObjects} objects`);

  let offset = 12;
  for (let objIndex = 0; objIndex < numObjects; objIndex++) {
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

    let typeStr;
    if (type === 1) typeStr = "commit";
    else if (type === 2) typeStr = "tree";
    else if (type === 3) typeStr = "blob";
    else if (type === 4) typeStr = "tag";
    else if (type === 6) {
      console.error(`Skipping delta object at #${objIndex}`);
      continue;
    } else {
      throw new Error(`Unknown object type ${type}`);
    }

    const objHash = hashobject(inflated, typeStr, true);
    console.error(`Wrote object ${objHash} (${typeStr})`);
  }
}
