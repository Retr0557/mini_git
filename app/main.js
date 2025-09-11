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


        case "clone":
            const repoUrl = process.argv[3];
            const destPath = process.argv[4] || path.basename(repoUrl, '.git');
            
            (async () => {
                try {
                    await clone(repoUrl, destPath);
                } catch (e) {
                    console.error(e.message);
                    process.exit(1);
                }
            })();
            break;
        
    default:
        throw new Error(`Unknown command ${command}`);
}




async function clone(repoUrl, destPath) {
    console.error(`Cloning into '${destPath}'...`);
    
    fs.mkdirSync(destPath, { recursive: true });
    process.chdir(destPath);
    createGitDirectory();
    
    const { headCommit } = await fetchRefs(repoUrl);
    
    await fetchObjects(repoUrl, headCommit);
    
    // Now that objects are in .git/objects, we can read the commit and checkout the tree
    const headObject = readobject(headCommit);
    const treeHash = headObject.content.toString().match(/tree (\S+)/)[1];
    
    checkoutTree(treeHash, process.cwd());
    
    fs.writeFileSync(path.join(".git", "HEAD"), `ref: refs/heads/main\n`);
    fs.writeFileSync(path.join(".git", "refs", "remotes", "origin", "main"), headCommit);
    
    console.log("Clone complete.");
}


// Add these functions after your existing ones

async function fetchObjects(repoUrl, commitHash) {
    const url = `${repoUrl}/git-upload-pack`;
    const data = `want ${commitHash}\nhave 0000000000000000000000000000000000000000\n\n`;

    const options = {
        method: "POST",
        headers: {
            "Content-Type": "application/x-git-upload-pack-request",
            "Content-Length": Buffer.byteLength(data),
        },
    };

    return new Promise((resolve, reject) => {
        const req = require("https").request(url, options, (res) => {
            const zlib = require("zlib");
            let buffer = Buffer.alloc(0);
            
            res.on('data', (chunk) => {
                buffer = Buffer.concat([buffer, chunk]);
            });

            res.on('end', () => {
                // Find the index of the 'PACK' signature
                const packfileIndex = buffer.indexOf('PACK');
                
                if (packfileIndex === -1) {
                    return reject(new Error("Could not find packfile signature in response."));
                }
                
                // Slice the buffer from the start of the packfile data
                const packfileData = buffer.slice(packfileIndex);
                
                // Decompress the packfile
                const decompressed = zlib.inflateSync(packfileData);
                
                // Simplified object extraction logic
                // This assumes the decompressed buffer contains a single stream of concatenated objects.
                let i = 0;
                while (i < decompressed.length) {
                    const nullIndex = decompressed.indexOf(0, i);
                    if (nullIndex === -1) break;

                    const header = decompressed.slice(i, nullIndex).toString();
                    const [type, sizeStr] = header.split(" ");
                    const size = parseInt(sizeStr, 10);
                    const contentStart = nullIndex + 1;
                    const contentEnd = contentStart + size;
                    
                    if (contentEnd > decompressed.length) break;

                    const content = decompressed.slice(contentStart, contentEnd);
                    hashobject(content, type, true);
                    
                    i = contentEnd;
                }
                
                resolve();
            });
        });
        req.on("error", reject);
        req.write(data);
        req.end();
    });
}



async function fetchRefs(repoUrl) {
    const url = `${repoUrl}/info/refs?service=git-upload-pack`;
    return new Promise((resolve, reject) => {
        https.get(url, (res) => {
            let data = "";
            res.on("data", (chunk) => data += chunk);
            res.on("end", () => {
                const lines = data.split('\n').filter(line => line.length > 0);
                const refs = new Map();
                let headRef = null;
                
                for (let line of lines) {
                    const parts = line.split(" ");
                    if (parts.length < 2) continue;
                    
                    const hash = parts[0].substring(4);
                    const ref = parts[1];
                    refs.set(ref, hash);

                    if (ref.startsWith('HEAD:')) {
                        const targetRef = ref.split(':')[1];
                        headRef = targetRef;
                    }
                }
                
                if (!headRef) {
                    if (refs.has('refs/heads/main')) {
                        headRef = 'refs/heads/main';
                    } else if (refs.has('refs/heads/master')) {
                        headRef = 'refs/heads/master';
                    }
                }

                const headCommit = refs.get(headRef);
                if (!headCommit) {
                    return reject(new Error("Could not find HEAD reference"));
                }
                
                resolve({ headCommit, refs });
            });
        }).on("error", reject);
    });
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



