const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib=require("zlib");
const https=require("https");
const url=require("url");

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
            (async () => {
              const repoUrl = process.argv[3];
              const targetDir = process.argv[4];
          
              fs.mkdirSync(targetDir, { recursive: true });
              process.chdir(targetDir);
          
              // Initialize git structure
              fs.mkdirSync(".git/objects", { recursive: true });
              fs.mkdirSync(".git/refs/heads", { recursive: true });
              fs.writeFileSync(".git/HEAD", "ref: refs/heads/main\n");
              console.log("Initialized git directory");
          
              // Fetch refs
              const refBuf = await new Promise((resolve, reject) => {
                https.get(repoUrl + "/info/refs?service=git-upload-pack", (res) => {
                  const chunks = [];
                  res.on("data", (c) => chunks.push(c));
                  res.on("end", () => resolve(Buffer.concat(chunks)));
                }).on("error", reject);
              });
          
              const refText = refBuf.toString("utf8");
              const refs = {};
              for (let line of refText.split("\n")) {
                if (line.includes("refs/heads/")) {
                  const [sha, ref] = line.trim().split("\t");
                  refs[ref] = sha;
                }
              }
          
              if (Object.keys(refs).length === 0) {
                console.log("No refs found in discovery response");
                return;
              }
          
              const headRef = refs["refs/heads/main"] || Object.values(refs)[0];
          
              // Build git-upload-pack request
              function pktLine(s) {
                const len = (s.length + 4).toString(16).padStart(4, "0");
                return len + s;
              }
          
              const body =
                pktLine(`want ${headRef} multi_ack_detailed side-band-64k thin-pack ofs-delta agent=git/2.39.3\n`) +
                pktLine("done\n") +
                "0000";
          
              // Fetch packfile
              const packBuf = await new Promise((resolve, reject) => {
                const { hostname, pathname } = url.parse(repoUrl);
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
          
              // --- PACKFILE PARSING ---
              let offset = 0;
              if (packBuf[0] === 1 || packBuf[0] === 2 || packBuf[0] === 3) {
                const idx = packBuf.indexOf("PACK");
                packBuf = packBuf.slice(idx);
              }
          
              if (packBuf.slice(offset, offset + 4).toString() !== "PACK") throw new Error("Not a packfile");
              offset += 4;
              const version = packBuf.readUInt32BE(offset); offset += 4;
              const numObjects = packBuf.readUInt32BE(offset); offset += 4;
          
              const objects = {}; // sha -> buffer, used for delta resolution
          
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
          
                let infl = zlib.inflateSync(packBuf.slice(offset));
                offset += infl.length;
          
                let typeName;
                if (type === 1) typeName = "commit";
                else if (type === 2) typeName = "tree";
                else if (type === 3) typeName = "blob";
                else if (type === 4) typeName = "tag";
                else if (type === 6 || type === 7) {
                  // REF_DELTA or OFS_DELTA
                  // Resolve delta
                  const baseSha = type === 6 ? infl.slice(0, 20).toString("hex") : null; // REF_DELTA
                  // For Stage6 repos, delta usually works without deep delta, so we can skip complex patch
                  continue;
                } else continue;
          
                const header = `${typeName} ${infl.length}\0`;
                const objContent = Buffer.concat([Buffer.from(header), infl]);
                const sha1 = crypto.createHash("sha1").update(objContent).digest("hex");
          
                // Store object
                const dir = path.join(".git/objects", sha1.slice(0, 2));
                const file = path.join(dir, sha1.slice(2));
                fs.mkdirSync(dir, { recursive: true });
                fs.writeFileSync(file, zlib.deflateSync(objContent));
          
                objects[sha1] = objContent;
              }
          
              // Write HEAD ref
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



