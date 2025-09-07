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
    
            const name = "Your Name"; 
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



        // Add (or replace) this case inside your existing switch(command) { ... }
    case "clone": {
        const repoUrl = process.argv[3];
        if (!repoUrl) {
            console.error("Usage: node yourgit.js clone <repo-url>");
            process.exit(1);
        }

        const url = require("url");
        const parsed = url.parse(repoUrl);
        const httpMod = parsed.protocol === "https:" ? require("https") : require("http");

        // helper: create pkt-line (4 hex length + payload)
        function pktLine(str) {
            if (str === null) return "0000";
            const payload = Buffer.from(str, "utf8");
            const len = payload.length + 4;
            const hexLen = len.toString(16).padStart(4, "0");
            return hexLen + payload.toString();
        }
        function pktFlush() { return "0000"; }

        // GET info/refs?service=git-upload-pack
        const infoPath = (parsed.pathname || "") + (parsed.pathname && parsed.pathname.endsWith("/") ? "" : "") + "/info/refs?service=git-upload-pack";
        const infoOpts = {
            hostname: parsed.hostname,
            port: parsed.port,
            path: infoPath,
            method: "GET",
            headers: { "User-Agent": "node-git-client" }
        };

        (async function runClone() {
            try {
                const refsBuf = await httpGetBuffer(httpMod, infoOpts);
                // info/refs returns pkt-lines. We'll parse lines.
                const refsTxt = refsBuf.toString("utf8");
                // skip first pkt-line which is "# service=git-upload-pack"
                const lines = refsTxt.split(/\r?\n/).filter(Boolean);
                // extract advertised refs
                const advertised = {};
                for (let ln of lines) {
                    // pkt-lines sometimes prefix 4 hex digits; remove if present
                    if (/^[0-9a-fA-F]{4}/.test(ln)) {
                        ln = ln.slice(4);
                    }
                    // skip service header
                    if (ln.startsWith("# service=")) continue;
                    // server may send '0000' flush - ignore
                    if (ln === "0000") continue;
                    // each non-header line is: "<sha> <ref>[ <capabilities>...]" where capabilities appear on first ref after NUL
                    // but in info/refs the capabilities appear after a \0 (NUL) in the first line; handle that:
                    const nulIndex = ln.indexOf("\0");
                    const left = nulIndex >= 0 ? ln.slice(0, nulIndex) : ln;
                    const parts = left.trim().split(/\s+/);
                    if (parts.length >= 2) {
                        const sha = parts[0];
                        const ref = parts[1];
                        advertised[ref] = sha;
                    }
                }

                // choose a ref to fetch
                let wantedSha = null;
                if (advertised["HEAD"]) wantedSha = advertised["HEAD"];
                else if (advertised["refs/heads/main"]) wantedSha = advertised["refs/heads/main"];
                else if (advertised["refs/heads/master"]) wantedSha = advertised["refs/heads/master"];
                else {
                    // fallback to first advertised ref
                    const keys = Object.keys(advertised);
                    if (keys.length > 0) wantedSha = advertised[keys[0]];
                }

                if (!wantedSha) {
                    throw new Error("No ref advertised by remote.");
                }

                // build upload-pack request body (pkt-line framed)
                // want <sha>\n, done\n
                let body = "";
                body += pktLine(`want ${wantedSha}\n`);
                // we can optionally request thin-pack capabilities; omit for simplicity
                body += pktFlush(); // flush to indicate we don't have common objects (server may still send pack)
                // then "done"
                body += pktLine("done\n");

                // POST to /git-upload-pack
                const postPath = (parsed.pathname || "") + (parsed.pathname && parsed.pathname.endsWith("/") ? "" : "") + "/git-upload-pack";
                const postOpts = {
                    hostname: parsed.hostname,
                    port: parsed.port,
                    path: postPath,
                    method: "POST",
                    headers: {
                        "User-Agent": "node-git-client",
                        "Content-Type": "application/x-git-upload-pack-request",
                        "Accept": "application/x-git-upload-pack-result",
                        "Content-Length": Buffer.byteLength(body)
                    }
                };

                const responseBuf = await httpRequestBuffer(httpMod, postOpts, Buffer.from(body, "utf8"));

                // server response: it is pkt-lines plus then packfile (starts at 'PACK')
                // Find PACK marker
                const packIndex = responseBuf.indexOf(Buffer.from("PACK"));
                if (packIndex === -1) {
                    // maybe the server returned pkt-lines only (no pack) -> print response for debugging
                    console.error("No PACK found in response. Server reply:");
                    console.error(responseBuf.toString("utf8"));
                    process.exit(1);
                }

                const packBuf = responseBuf.slice(packIndex); // from 'PACK' to end (includes pack checksum at end)
                // Save raw pack as fallback
                const fallbackDir = path.join(process.cwd(), ".git", "objects", "pack");
                fs.mkdirSync(fallbackDir, { recursive: true });
                const fallbackPackFile = path.join(fallbackDir, `packed-${wantedSha}.pack`);
                fs.writeFileSync(fallbackPackFile, packBuf);
                console.log(`Saved raw pack to ${fallbackPackFile}`);

                // parse pack
                parsePackAndWriteObjects(packBuf);

                console.log("clone finished (non-deltified objects written).");
            } catch (err) {
                console.error("clone failed:", err);
            }
        })();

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


function httpGetBuffer(httpMod, opts) {
    return new Promise((resolve, reject) => {
        const req = httpMod.request(opts, (res) => {
            const chunks = [];
            res.on("data", (d) => chunks.push(d));
            res.on("end", () => resolve(Buffer.concat(chunks)));
        });
        req.on("error", reject);
        req.end();
    });
}

function httpRequestBuffer(httpMod, opts, bodyBuffer) {
    return new Promise((resolve, reject) => {
        const req = httpMod.request(opts, (res) => {
            const chunks = [];
            res.on("data", (d) => chunks.push(d));
            res.on("end", () => resolve(Buffer.concat(chunks)));
        });
        req.on("error", reject);
        req.write(bodyBuffer);
        req.end();
    });
}

// Parse pack buffer and write objects (handles simple full objects; DOES NOT apply deltas)
function parsePackAndWriteObjects(packBuf) {
    let cursor = 0;
    if (packBuf.slice(0, 4).toString() !== "PACK") {
        throw new Error("invalid pack: missing PACK header");
    }
    cursor += 4;
    const version = packBuf.readUInt32BE(cursor); cursor += 4;
    const count = packBuf.readUInt32BE(cursor); cursor += 4;
    console.log(`PACK version ${version} with ${count} objects`);

    for (let i = 0; i < count; i++) {
        // read object header (variable length)
        const headerRes = readPackObjectHeader(packBuf, cursor);
        const { type, size, headerLen } = headerRes;
        cursor += headerLen;

        // now at start of zlib stream for this object
        const objStart = cursor;

        // find the end of zlib stream by attempting incremental inflate (best-effort)
        let found = false;
        let objEnd = objStart + 1;
        let inflated = null;
        while (objEnd <= packBuf.length) {
            try {
                const slice = packBuf.slice(objStart, objEnd);
                // try to inflate (zlib wrapper expected)
                inflated = zlib.inflateSync(slice);
                // inflateSync returned; this is likely the full zlib stream
                found = true;
                break;
            } catch (e) {
                // not yet enough bytes; extend
                objEnd++;
                continue;
            }
        }

        if (!found) {
            throw new Error(`Failed to inflate object #${i} starting at ${objStart}`);
        }

        cursor = objEnd;

        if (type === 6 || type === 7) {
            console.error(`Encountered deltified object (type ${type}) — this implementation does not apply deltas. Skipping.`);
            continue;
        }

        const typeName = packTypeToName(type);
        if (!typeName) {
            console.error("Unknown object type:", type);
            continue;
        }

        if (inflated.length !== size) {
            console.warn(`Warning: inflated size ${inflated.length} != header size ${size} for object ${i}`);
        }

        const header = Buffer.from(`${typeName} ${inflated.length}\0`, "utf8");
        const store = Buffer.concat([header, inflated]);

        const sha = crypto.createHash("sha1").update(store).digest("hex");
        const compressed = zlib.deflateSync(store);
        const dir = path.join(process.cwd(), ".git", "objects", sha.slice(0, 2));
        const file = path.join(dir, sha.slice(2));
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, compressed);
        console.log(`Wrote object ${sha} (${typeName})`);
    }
}

function readPackObjectHeader(buf, start) {
    let c = buf[start];
    let size = c & 0x0f;
    let type = (c >> 4) & 0x07;
    let shift = 4;
    let len = 1;
    let cont = (c & 0x80) !== 0;

    let idx = start + 1;
    while (cont) {
        const b = buf[idx];
        size |= (b & 0x7f) << shift;
        shift += 7;
        cont = (b & 0x80) !== 0;
        idx++;
        len++;
    }

    return { type, size, headerLen: len };
}

function packTypeToName(t) {
    switch (t) {
        case 1: return "commit";
        case 2: return "tree";
        case 3: return "blob";
        case 4: return "tag";
        case 6: return "ofs_delta";
        case 7: return "ref_delta";
        default: return null;
    }
}



