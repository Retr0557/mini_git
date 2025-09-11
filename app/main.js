const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib=require("zlib");
const https=require("https");

console.error("Logs from your program will appear here!");

const command = process.argv[2];

 switch (command) {

   case "init":
     createGitDirectory();
        break;
   

    case "hash-object":
        if(process.argv[3]!=='-w'){
            console.error('Use format : hash-object -w <file>');

        }
        const filePath=process.argv[4];
        const content=fs.readFileSync(filePath);
        var hashobj=hashobject(content,"blob",true);
        console.log(hashobj);
        break;

    case "cat-file":
        if(process.argv[3]!=='-p'){
            console.error('Usage: git cat-file -p hash');
        }
        let hashtoread=process.argv[4];
        var obj=readobject(hashtoread);
        if(obj.type==="blob"){
            process.stdout.write(obj.content);
        }
        else{
            console.log(obj);
        }
        break;

        case "ls-tree":
            let option = process.argv[3];
            if (option !== '--name-only') {
                console.error('Usage: git ls-tree --name-only <hash>');
                process.exit(1);
            }
        
            let tree_sha = process.argv[4];
            var obj = readobject(tree_sha);
        
            if (obj.type !== 'tree') {
                console.error('hash provided is not of a tree');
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
            

        case "commit-tree": {
            const treeSha = process.argv[3];
            let parentSha = null;
            let message = null;
    
            for (let i = 4; i < process.argv.length; i++) {
                if (process.argv[i] === "-p") {
                    parentSha = process.argv[i + 1];
                    i++;
                } else if (process.argv[i] === "-m") {
                    message = process.argv[i + 1];
                    i++;
                }
            }
    
            if (!message) {
                console.error("Usage: git commit-tree <tree_sha> [-p <parent_sha>] -m <message>");
                process.exit(1);
            }
    
            const name = "Your Name";  // you can make configurable later
            const email = "you@example.com";
            const timestamp = Math.floor(Date.now() / 1000);
            const timezoneOffset = new Date().getTimezoneOffset();
            const sign = timezoneOffset > 0 ? "-" : "+";
            const tzHours = String(Math.floor(Math.abs(timezoneOffset) / 60)).padStart(2, "0");
            const tzMinutes = String(Math.abs(timezoneOffset) % 60).padStart(2, "0");
            const timezone = `${sign}${tzHours}${tzMinutes}`;
    
            let commitContent = "";
            commitContent += `tree ${treeSha}\n`;
            if (parentSha) {
                commitContent += `parent ${parentSha}\n`;
            }
            commitContent += `author ${name} <${email}> ${timestamp} ${timezone}\n`;
            commitContent += `committer ${name} <${email}> ${timestamp} ${timezone}\n\n`;
            commitContent += `${message}\n`;
    
            const commitHash = hashobject(Buffer.from(commitContent), "commit", true);
            console.log(commitHash);
            break;
        }


        







        case "clone": {
            const https = require("https");
            const { URL } = require("url");
          
            (async () => {
              const repoUrl = process.argv[3];
              const targetDir = process.argv[4];
          
              // 1️⃣ Initialize target directory
              fs.mkdirSync(targetDir, { recursive: true });
              process.chdir(targetDir);
              fs.mkdirSync(".git/objects", { recursive: true });
              fs.mkdirSync(".git/refs/heads", { recursive: true });
              fs.writeFileSync(".git/HEAD", "ref: refs/heads/main\n");
              console.log("Initialized git directory");
          
              // 2️⃣ Fetch remote refs
              const refBuf = await new Promise((resolve, reject) => {
                https.get(repoUrl + "/info/refs?service=git-upload-pack", (res) => {
                  const chunks = [];
                  res.on("data", (c) => chunks.push(c));
                  res.on("end", () => resolve(Buffer.concat(chunks)));
                }).on("error", reject);
              });
          
              const refs = {};
              const refText = refBuf.toString("utf8");
              for (let line of refText.split("\n")) {
                if (line.includes("refs/heads/")) {
                  const [sha, ref] = line.trim().split("\t");
                  refs[ref] = sha;
                }
              }
              if (!Object.keys(refs).length) throw new Error("No refs found");
          
              const headRef = refs["refs/heads/main"] || Object.values(refs)[0];
          
              // 3️⃣ Build git-upload-pack request
              function pktLine(s) {
                const len = (s.length + 4).toString(16).padStart(4, "0");
                return len + s;
              }
              const body = pktLine(`want ${headRef}\n`) + pktLine("done\n") + "0000";
          
              // 4️⃣ Request packfile
              const packBuf = await new Promise((resolve, reject) => {
                const { hostname, pathname } = new URL(repoUrl);
                const options = {
                  hostname,
                  path: pathname + "/git-upload-pack",
                  method: "POST",
                  headers: {
                    "Content-Type": "application/x-git-upload-pack-request",
                    "Content-Length": Buffer.byteLength(body),
                  },
                };
                const req = https.request(options, (res) => {
                  const chunks = [];
                  res.on("data", (c) => chunks.push(c));
                  res.on("end", () => resolve(Buffer.concat(chunks)));
                });
                req.on("error", reject);
                req.write(body);
                req.end();
              });
          
              // 5️⃣ Extract channel 2 (packfile) from side-band
              let offset = 0;
              const chunks = [];
              while (offset < packBuf.length) {
                const len = parseInt(packBuf.slice(offset, offset + 4).toString("hex"), 16);
                if (len === 0) break; // flush
                offset += 4;
                const type = packBuf[offset++];
                const data = packBuf.slice(offset, offset + len - 5);
                offset += len - 5;
                if (type === 2) chunks.push(data);
              }
              const pack = Buffer.concat(chunks);
          
              // 6️⃣ Parse packfile header
              if (pack.slice(0, 4).toString() !== "PACK") throw new Error("Not a packfile");
              let pOffset = 4;
              const version = pack.readUInt32BE(pOffset); pOffset += 4;
              const numObjects = pack.readUInt32BE(pOffset); pOffset += 4;
          
              const objectMap = {}; // sha1 -> content (for delta resolution)
          
              // 7️⃣ Helper to store object in .git/objects
              function storeObject(typeName, content) {
                const header = `${typeName} ${content.length}\0`;
                const obj = Buffer.concat([Buffer.from(header), content]);
                const sha1 = crypto.createHash("sha1").update(obj).digest("hex");
                const dir = path.join(".git/objects", sha1.slice(0, 2));
                const file = path.join(dir, sha1.slice(2));
                fs.mkdirSync(dir, { recursive: true });
                fs.writeFileSync(file, zlib.deflateSync(obj));
                return sha1;
              }
          
              // 8️⃣ Function to apply REF_DELTA or OFS_DELTA
              function applyDelta(base, delta) {
                let offset = 0;
          
                function readVarInt(buf) {
                  let res = 0, shift = 0;
                  while (true) {
                    const b = buf[offset++];
                    res |= (b & 0x7f) << shift;
                    if (!(b & 0x80)) break;
                    shift += 7;
                  }
                  return res;
                }
          
                const baseSize = readVarInt(delta);
                const resultSize = readVarInt(delta);
                const result = Buffer.alloc(resultSize);
                let pos = 0;
          
                while (offset < delta.length) {
                  const cmd = delta[offset++];
                  if (cmd & 0x80) {
                    // copy from base
                    let cpOffset = 0, cpSize = 0;
                    if (cmd & 0x01) cpOffset |= delta[offset++];
                    if (cmd & 0x02) cpOffset |= delta[offset++] << 8;
                    if (cmd & 0x04) cpOffset |= delta[offset++] << 16;
                    if (cmd & 0x08) cpOffset |= delta[offset++] << 24;
                    if (cmd & 0x10) cpSize |= delta[offset++];
                    if (cmd & 0x20) cpSize |= delta[offset++] << 8;
                    if (cmd & 0x40) cpSize |= delta[offset++] << 16;
                    if (!cpSize) cpSize = 0x10000;
                    base.copy(result, pos, cpOffset, cpOffset + cpSize);
                    pos += cpSize;
                  } else if (cmd) {
                    // insert literal
                    delta.copy(result, pos, offset, offset + cmd);
                    offset += cmd;
                    pos += cmd;
                  } else {
                    throw new Error("Invalid delta command 0");
                  }
                }
          
                return result;
              }
          
              // 9️⃣ Parse objects
              for (let i = 0; i < numObjects; i++) {
                let c = pack[pOffset++];
                let type = (c >> 4) & 7;
                let size = c & 0xf;
                let shift = 4;
                while (c & 0x80) {
                  c = pack[pOffset++];
                  size |= (c & 0x7f) << shift;
                  shift += 7;
                }
          
                // decompress
                const infl = zlib.inflateSync(pack.slice(pOffset));
                pOffset += infl.length;
          
                let typeName;
                let content = infl;
          
                if (type === 1) typeName = "commit";
                else if (type === 2) typeName = "tree";
                else if (type === 3) typeName = "blob";
                else if (type === 4) typeName = "tag";
                else if (type === 6) {
                  typeName = "delta";
                  // REF_DELTA
                  const baseSha = infl.slice(0, 20).toString("hex");
                  const delta = infl.slice(20);
                  content = applyDelta(Buffer.from(objectMap[baseSha]), delta);
                  typeName = "commit"; // assume base type
                } else if (type === 7) {
                  typeName = "delta";
                  // OFS_DELTA (Stage6 can skip, but this is placeholder)
                  continue;
                } else continue;
          
                const sha1 = storeObject(typeName, content);
                objectMap[sha1] = content;
              }
          
              // 10️⃣ Write main ref
              fs.writeFileSync(".git/refs/heads/main", headRef + "\n");
          
            })().catch((err) => {
              console.error("Clone error:", err);
              process.exit(1);
            });
          
            break;
          }
          
          
          
          
          
          
        
    default:
        throw new Error(`Unknown command ${command}`);
}


  function createGitDirectory() {
    fs.mkdirSync(path.join(process.cwd(), ".git"), { recursive: true });
    fs.mkdirSync(path.join(process.cwd(), ".git", "objects"), { recursive: true });
    fs.mkdirSync(path.join(process.cwd(), ".git", "refs"), { recursive: true });
    fs.writeFileSync(path.join(process.cwd(), ".git", "HEAD"), "ref: refs/heads/main\n");
   console.log("Initialized git directory");
 }


 function hashobject(content, type, write) {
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
                hash: treeHash
            });
        } else {
            const content = fs.readFileSync(fullPath);
            const blobHash = hashobject(content, "blob", true);

            entries.push({
                mode: "100644",
                name: entry,
                hash: blobHash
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



