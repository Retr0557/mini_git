const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib=require("zlib");
const https = require("https");
const http = require("http");
const { execSync } = require("child_process");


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
            

        case "commit-tree": 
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
        

        case "clone":
            (async () => {
                const remote = process.argv[3];
                const dest = process.argv[4] || path.basename(remote).replace(/\.git$/, "");
                if (!remote) {
                console.error("Usage: node yourgit.js clone <remote_url> [target_dir]");
                process.exit(1);
                }
                try {
                await cloneSmartHttp(remote, dest);
                } catch (err) {
                console.error("Clone failed:", err);
                process.exit(1);
                }
            })();
            break;

        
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





// at top of your file (if not already)


// Utility: encode a pkt-line (string or Buffer)
function pktLine(bufOrStr) {
  const payload = Buffer.isBuffer(bufOrStr) ? bufOrStr : Buffer.from(String(bufOrStr));
  const len = 4 + payload.length;
  const hex = len.toString(16).padStart(4, "0");
  return Buffer.concat([Buffer.from(hex, "utf8"), payload]);
}
function pktFlush() { return Buffer.from("0000", "utf8"); }

// minimal pkt-line parse: returns array of Buffer (payloads), stops on flush
function parsePktLines(buffer) {
  let i = 0;
  const out = [];
  while (i + 4 <= buffer.length) {
    const lenHex = buffer.slice(i, i + 4).toString("utf8");
    const len = parseInt(lenHex, 16);
    i += 4;
    if (len === 0) { // flush
      out.push(null);
      continue;
    }
    if (len < 4 || i + (len - 4) > buffer.length) break; // truncated
    const payload = buffer.slice(i, i + (len - 4));
    out.push(payload);
    i += (len - 4);
  }
  return out;
}

// Finds the index of the first occurrence of "PACK" (packfile header) in buf
function findPackStart(buf) {
  const needle = Buffer.from("PACK");
  return buf.indexOf(needle);
}

// Do an HTTP(S) request and return Promise<Buffer>
function httpRequestBuffer(urlObj, method = "GET", headers = {}, bodyBuffer = null) {
  return new Promise((resolve, reject) => {
    const client = urlObj.protocol === "https:" ? https : http;
    const opts = {
      method,
      hostname: urlObj.hostname,
      port: urlObj.port,
      path: urlObj.path,
      headers
    };
    const req = client.request(opts, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve(Buffer.concat(chunks)));
    });
    req.on("error", reject);
    if (bodyBuffer) req.write(bodyBuffer);
    req.end();
  });
}

// main clone implementation
async function cloneSmartHttp(remoteUrl, targetDir) {
  // ensure target dir
  fs.mkdirSync(targetDir, { recursive: true });
  const gitDir = path.join(targetDir, ".git");
  fs.mkdirSync(gitDir, { recursive: true });

  const url = new URL(remoteUrl);
  // 1) info/refs discovery
  const infoPath = `${url.pathname.replace(/\/$/, "")}/info/refs?service=git-upload-pack`;
  const infoUrl = new URL(remoteUrl);
  infoUrl.pathname = infoPath;
  const infoBuf = await httpRequestBuffer(infoUrl, "GET", {
    "Accept": "*/*"
  });

  const pktLines = parsePktLines(infoBuf);
  const refs = {};
  for (let p of pktLines) {
    if (!p) continue;
    const s = p.toString("utf8").trim();
    if (!s || s.startsWith("#")) continue;
    const sp = s.indexOf(" ");
    if (sp === -1) continue;
    const sha = s.slice(0, sp);
    let refAndCaps = s.slice(sp + 1);
    const nulIndex = refAndCaps.indexOf("\0");
    const ref = nulIndex === -1 ? refAndCaps : refAndCaps.slice(0, nulIndex);
    refs[ref] = sha;
  }

  if (Object.keys(refs).length === 0) {
    throw new Error("No refs discovered from server");
  }

  const headRef = Object.keys(refs).find(r => r === "HEAD" || r === "refs/heads/main" || r === "refs/heads/master") || Object.keys(refs)[0];

  const wantLines = [];
  for (const [ref, sha] of Object.entries(refs)) {
    wantLines.push(`want ${sha}\n`);
  }
  const bodyParts = [];
  for (const wl of wantLines) bodyParts.push(pktLine(wl));
  bodyParts.push(pktFlush());
  bodyParts.push(pktLine("done\n"));
  const requestBody = Buffer.concat(bodyParts);

  const postUrl = new URL(remoteUrl);
  postUrl.pathname = `${url.pathname.replace(/\/$/, "")}/git-upload-pack`;

  const postHeaders = {
    "Content-Type": "application/x-git-upload-pack-request",
    "Accept": "application/x-git-upload-pack-result"
  };

  const respBuf = await httpRequestBuffer(postUrl, "POST", postHeaders, requestBody);

  const packStart = findPackStart(respBuf);
  if (packStart === -1) {
    throw new Error("No PACK found in server response (server may have sent only pkt-lines or an error)");
  }

  const packBuf = respBuf.slice(packStart);

  const packsDir = path.join(gitDir, "objects", "pack");
  fs.mkdirSync(packsDir, { recursive: true });
  const packHash = crypto.createHash("sha1").update(packBuf).digest("hex");
  const packFileName = `pack-${packHash}.pack`;
  const packFilePath = path.join(packsDir, packFileName);
  fs.writeFileSync(packFilePath, packBuf);

  // 3) run git index-pack to generate .idx
  try {
    // create .idx alongside the pack file using git index-pack
    // IMPORTANT: This requires 'git' binary in PATH.
    execSync(`git index-pack --stdin -o ${packFilePath}.idx ${packFilePath}`, { stdio: "inherit" });
  } catch (err) {
    // fallback: try simple index-pack without stdin
    try {
      execSync(`git index-pack -v ${packFilePath}`, { stdio: "inherit" });
    } catch (err2) {
      throw new Error("git index-pack failed. Ensure git is installed and in PATH. Errors:\n" + err.message + "\n" + (err2 ? err2.message : ""));
    }
  }

  // 4) write refs into .git/refs/heads
  for (const [ref, sha] of Object.entries(refs)) {
    if (!ref.startsWith("refs/heads/")) continue;
    const branch = ref.slice("refs/heads/".length);
    const rpath = path.join(gitDir, "refs", "heads", branch);
    fs.mkdirSync(path.dirname(rpath), { recursive: true });
    fs.writeFileSync(rpath, sha + "\n");
  }

  // set HEAD to point to detected branch (if HEAD was advertised as a ref, write it; else point to first branch)
  let defaultBranch = "refs/heads/" + (Object.keys(refs).find(r => r === "refs/heads/main") ? "main" : Object.keys(refs).find(r => r.startsWith("refs/heads/"))?.slice("refs/heads/".length) || "master");
  if (!defaultBranch) defaultBranch = "refs/heads/master";
  fs.writeFileSync(path.join(gitDir, "HEAD"), `ref: ${defaultBranch}\n`);

  // 5) run a checkout to populate working tree (uses git)
  try {
    execSync(`git --git-dir=${gitDir} --work-tree=${targetDir} checkout -f`, { stdio: "inherit" });
  } catch (err) {
    // Non-fatal: user can run checkout manually
    console.error("Warning: git checkout failed — working tree may not be populated. Run `git --git-dir=.git --work-tree=. checkout -f` inside target dir.", err.message);
  }

  console.log(`Cloned ${remoteUrl} -> ${targetDir}`);
}



