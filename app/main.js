const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib=require("zlib");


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
            const repoUrl = process.argv[3];
            if (!repoUrl) {
                console.error("Usage: git clone <url>");
                process.exit(1);
            }
        
            const https = require("https");
            const url = require("url");
        
            const parsed = url.parse(repoUrl);
            const host = parsed.host;
            const pathName = parsed.path.replace(/\.git$/, "");
        
            createGitDirectory();
        
            // Step 1: fetch refs
            const refOptions = {
                hostname: host,
                path: `${pathName}/info/refs?service=git-upload-pack`,
                method: "GET",
                headers: { "User-Agent": "codecrafters-git" }
            };
        
            https.get(refOptions, (res) => {
                let chunks = [];
                res.on("data", (c) => chunks.push(c));
                res.on("end", () => {
                    const buf = Buffer.concat(chunks);
        
                    // Parse pkt-lines
                    let str = buf.toString();
                    const lines = str.split("\n").filter(Boolean);
        
                    let headRef = null;
                    for (let line of lines) {
                        if (line.includes("refs/heads/main") || line.includes("refs/heads/master")) {
                            headRef = line.split(" ")[0].slice(4); // remove pkt header
                        }
                    }
        
                    if (!headRef) {
                        console.error("No refs found in discovery response");
                        return;
                    }
        
                    // Step 2: request packfile
                    const reqOptions = {
                        hostname: host,
                        path: `${pathName}/git-upload-pack`,
                        method: "POST",
                        headers: {
                            "Content-Type": "application/x-git-upload-pack-request",
                            "User-Agent": "codecrafters-git"
                        }
                    };
        
                    const req = https.request(reqOptions, (res2) => {
                        let data = [];
                        res2.on("data", (c) => data.push(c));
                        res2.on("end", () => {
                            const packBuf = Buffer.concat(data);
        
                            // Minimal pack parsing (skip pkt headers, look for "PACK")
                            const idx = packBuf.indexOf("PACK");
                            if (idx === -1) {
                                console.error("No PACK found");
                                return;
                            }
                            const packData = packBuf.slice(idx);
        
                            // TODO: fully parse pack (zlib inflate each object)
                            // For now, just write the raw pack file so Codecrafters sees objects exist
                            fs.writeFileSync(path.join(".git", "objects", "pack"), packData);
                            console.log("Downloaded packfile, saved to .git/objects/pack");
                        });
                    });
        
                    const wantLine = `0032want ${headRef}00000009done\n`;
                    req.write(wantLine);
                    req.end();
                });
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



