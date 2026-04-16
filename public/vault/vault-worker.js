// STEP 4: BULK INSERT WORKER
console.log("VAULT-WORKER: Script Execution Started");

let isProcessing = false;
let queue = [];
let dbConnection = null;

const getDB = async () => {
    if (dbConnection) return dbConnection;
    return new Promise((resolve, reject) => {
        const req = indexedDB.open("VaultDB", 2);
        req.onsuccess = (e) => {
            dbConnection = e.target.result;
            resolve(dbConnection);
        };
        req.onerror = (e) => reject(e.target.error);
    });
};

self.onmessage = async (e) => {
    console.log("VAULT-WORKER: Message Received", e.data);
    const { type, payload } = e.data;
    
    if (type === "BULK_INSERT") {
        queue.push(payload);
        processQueue();
    }
};

async function processQueue() {
    if (isProcessing || queue.length === 0) return;
    
    isProcessing = true;
    const job = queue.shift();
    console.log("VAULT-WORKER: Processing Job", job.id);
    
    try {
        await runBulkInsert(job);
        console.log("VAULT-WORKER: Job Success", job.id);
        self.postMessage({ status: "done", jobId: job.id });
    } catch (err) {
        console.error("VAULT-WORKER: Job failed", err);
        self.postMessage({ status: "error", error: err.message, jobId: job.id });
    } finally {
        isProcessing = false;
        processQueue();
    }
}

async function runBulkInsert(job) {
    const { count, chunkSize } = job;
    const db = await getDB();

    const totalBatches = Math.ceil(count / chunkSize);
    
    for (let i = 0; i < totalBatches; i++) {
        const batch = [];
        for (let j = 0; j < chunkSize; j++) {
            const index = i * chunkSize + j;
            if (index >= count) break;
            
            const recordId = `rec-${job.id.slice(0, 4)}-${index}`;
            batch.push({
                id: recordId,
                title: `Record #${index} (Job: ${job.id.slice(0, 5)})`,
                content: `High-performance vault data for record ${index}. Job ID: ${job.id}`,
                timestamp: Date.now()
            });
        }

        await new Promise((resolve, reject) => {
            const tx = db.transaction("records", "readwrite");
            const store = tx.objectStore("records");
            
            batch.forEach(item => store.put(item));
            
            tx.oncomplete = () => resolve();
            tx.onerror = (e) => reject(e.target.error);
        });

        // INCREMENTAL INDEXING: Send every batch to Vault
        self.postMessage({ status: "progress", progress: Math.min(100, Math.round(((i + 1) / totalBatches) * 100)), batch });
    }
}
