const net = require('node:net');
const crypto  = require('node:crypto')
const fs = require('node:fs')
const FileInitialize = require('./FileInitialize.js');
const CLIManager = require('./CLIManager.js')
let MAX_BLOCKS = 12
let peerPool;
let isConnecting = false
let activePeers = new Map()
let pendingConnections = new Map()
let info_hash
let torrentObj
let count = 1
let peer_id = 0
let bitfield
let masks = [0b10000000,0b01000000,0b00100000,0b00010000,0b00001000,0b00000100,0b000000010,0b00000001]    
let availabilityMap
let requestedPieces = new Map()
let numDownloaded = 0
let checkPeerTimer
let bannedPeers = new Map()
let CLI
async function start(p,t,pid){
    peerPool = p
    torrentObj = t
    info_hash = torrentObj.info_hash
    peer_id =  pid
    availabilityMap = Array.from({length:torrentObj.pieces.length},()=>new Set())
     CLI  = new CLIManager.CLI(torrentObj.pieces.length)
     CLI.updatePeers(peerPool.size,activePeers.size)
    createBitfield()
    connectToPeers(50,40)
    pieceTimeoutID = setInterval(()=>{
        checkForStalledBlocks()
        },8*1000)
}
async function connectToPeers(MAX_CONCURRENT_CORRECTIONS,MAX_INITIAL_PEERS){
    if(isConnecting){
        return
    }
    isConnecting = true
    let itr = 0
    let peersArray = [...peerPool]
    peersArray = shuffleArray(peersArray)
    while(itr<peerPool.size){ 
        let i = 0
        let promises = []
        while(itr<peerPool.size && i < MAX_CONCURRENT_CORRECTIONS){ 
          if(activePeers.has(peersArray[itr][1])){
            itr+=1
            i+=1
            continue
          }  
          let promise = establishConnection(peersArray[itr][1]).then((socket)=>{
         pendingConnections.delete(socket.key)
         if(activePeers.size <= MAX_INITIAL_PEERS ){
                activePeers.set(socket.key,{"socket":socket["socket"],"pid":socket.pid,"last seen":Date.now()})
                let intervalId = setInterval(()=>{
                    keepAlive(socket.key,socket["socket"])
                    },2*60*1000)
                activePeers.get(socket.key)["keepAliveId"] = intervalId
        }else{
            socket["socket"].destroy()
        }     
     }).catch((address)=>{
        peerPool.get(address).consecFailures+=1
        if(peerPool.get(address).consecFailures>=5){
            bannedPeers.set(address,structuredClone(peerPool.get(address)))
            //peerPool.delete(address)
        }
        pendingConnections.delete(address)
     })
     promises.push(promise)
     i+=1
     itr+=1
    }
    await Promise.all(promises)
    if(activePeers.size >=MAX_INITIAL_PEERS){
        break
    }
}
    checkPeerTimer = setTimeout(()=>{
        connectToPeers(30,40)
    },30*1000)
isConnecting = false
}
async function establishConnection(peer){
    let hsSuccess  = false   
    return new Promise((resolve,reject)=>{
    let clientSocket = net.createConnection({port:Number(peer.port),host:peer.ip},()=>{
    hand_shake(clientSocket)   
    })
    let initialTimeout = setTimeout(()=>{
//console.log(`Connection to ${peer.ip}:${peer.port} timed out`);
        clientSocket.destroy();
        reject(peer.ip + ":" + peer.port);
    },
    8*1000); 
    pendingConnections.set(peer.ip+":"+peer.port,clientSocket)
    let dataBuffer = Buffer.alloc(0)
    let payloadlength = 0
    let message = Buffer.alloc(0)
    let lengthObtained = false

    clientSocket.on('data',(data)=>{
          if(activePeers.has(peer.ip+':'+peer.port)){
        activePeers.get(peer.ip+':'+peer.port)["last seen"] = Date.now()
         }
        dataBuffer = Buffer.concat([dataBuffer,data])
        if(!hsSuccess){
            message = dataBuffer.subarray(0,68)
            if(message.length === 68){
                let valid = validateHandshake(message)
                if(valid.Valid){
                    resolve({"key":peer.ip+":"+peer.port,"socket":clientSocket,"pid":valid.pid})
                    if(hasAnyPiece(bitfield)){
                    sendBitfield(clientSocket)}
                    //console.log('connection created',peer.ip)
                    hsSuccess = true
                    clearTimeout(initialTimeout)
                    CLI.updatePeers(peerPool.size,activePeers.size)
                }
                else{
                    clearTimeout(initialTimeout)
                    reject(peer.ip+":"+peer.port)
                    clientSocket.destroy()
            }   
            dataBuffer = dataBuffer.subarray(68)
            }
            else{
                return
        }  
    }
      
    while(dataBuffer.length>0){
            count+=1
        
        if(!lengthObtained){
            let temp = getLength(dataBuffer);
            if(temp.complete){
                payloadlength = temp.length
                dataBuffer = dataBuffer.subarray(4)
                lengthObtained = true
            }else{
                break;
            } 
        }
        let temp = getPayload(payloadlength,dataBuffer)
        if(temp.complete){
            processPayload(temp.payload,clientSocket,peer.ip+":"+peer.port)
            dataBuffer = dataBuffer.subarray(payloadlength)
            lengthObtained = false
        }else{
            break;
        }
    }

})

clientSocket.on('end',()=>{
    //console.log(peer.ip+":"+peer.port+" disconnected")
})
clientSocket.on('error',()=>{
    reject(peer.ip+":"+peer.port)
})
clientSocket.on('close',(error)=>{
    if(error){
        //console.log(peer.ip+':'+peer.port,"connection disconnected due to error")
    }
    else{
        //console.log("connection closed")
        reject(peer.ip+":"+peer.port)
}
    if(activePeers.has(peer.ip+":"+peer.port)){
        clearInterval(activePeers.get(peer.ip+":"+peer.port).keepAliveId)
            activePeers.delete(peer.ip+":"+peer.port)
            CLI.updatePeers(peerPool.size,activePeers.size)
            peerPool.get(peer.ip+":"+peer.port)["amInterested"] = false
            peerPool.get(peer.ip+":"+peer.port)["peerChoking"] = true
}
        retrieveRequestedBlocks(peer.ip+":"+peer.port)
})

 })}

 
 function processPayload(payload,socket,peerkey){
    let option = payload[0]
    switch(option){
    case 5: let peerBf = payload.subarray(1)
            peerPool.get(peerkey)["Bitfield"] = peerBf
            addAvailablePieces(peerBf,socket,peerkey)
            break;
    case 1: //console.log(peerkey,"ALLOWED ME TO DOWNLOAD!!!")
            peerPool.get(peerkey)["peerChoking"] = false
            requestPiece(socket,peerkey)
            break;
    case 7:parseBlocks(payload,socket,peerkey);
            break;
    case 0:
            //console.log("This guy choked me",peerkey) 
            peerPool.get(peerkey)["peerChoking"] = true
            retrieveRequestedBlocks(peerkey)//Need to implement chalking mechanism. What to do when choked
            break;

}
 }
function parseBlocks(blockBuffer,socket,peerkey){
    let index =  blockBuffer.readUint32BE(1)
    let offset = blockBuffer.readUint32BE(5)
    let length = index < torrentObj["pieces"].length-1 ? torrentObj["piece length"]:torrentObj["length"] % torrentObj["piece length"]
if(requestedPieces.has(index)){
    blockBuffer.copy(requestedPieces.get(index).piece,offset,9)
    requestedPieces.get(index)["numReceived"]+=1
    let blockNo = Math.floor(offset/(16*1024))
    requestedPieces.get(index).Blocks[blockNo].status = "Downloaded"
    peerPool.get(peerkey).currentBlocks.delete(`${index}:${blockNo}`)
if(requestedPieces.get(index).numReceived >= Math.ceil(length/(16*1024))){
    parsePiece(index,socket,peerkey)
}else {
   let i = requestBlock(index,socket,peerkey)
   if(i==-1){
    requestPiece(socket,peerkey)
   }
}}
}

function parsePiece(index,socket,peerkey){
    let piece = requestedPieces.get(index).piece
    let hash = crypto.createHash('sha1')
    hash.update(piece)
    let curhash = hash.digest()
    let oghash = torrentObj["pieces"][index]
if(curhash.equals(oghash)){
    let fileInfo = FileInitialize.getFileInfo(index)
    for(let file of fileInfo){
    let writeStream = fs.createWriteStream(file.path,{flags:'r+',start:file['fileOffset']})
    writeStream.write(piece.subarray(file.pieceStartOffset,file.pieceStartOffset+file.segmentLength))
    writeStream.end()    
}   
    requestedPieces.get(index).piece = null
    requestedPieces.delete(index)
    setBitfield(index)
    numDownloaded+=1
    //console.log(peerkey," ",torrentObj.pieces.length," Pieces downloaded ",numDownloaded)
    CLI.showDownloadProgress(numDownloaded)
    sendHave(index)
    if(numDownloaded >= torrentObj.pieces.length){
        //console.log("Download Complete",bitfield)
        clearTimeout(checkPeerTimer)
    }else{
    requestPiece(socket,peerkey)
}
}else{
    requestedPieces.delete(index)
    requestPiece(socket,peerkey)
}

}
function requestPiece(socket,peerkey,piece){
    let pieceIndex = (piece!=undefined && piece != null)?piece:assignPiece(peerkey)
    let blockIndex = 0
    if(pieceIndex!=-1){
        let pieceLength = pieceIndex <torrentObj["pieces"].length-1? torrentObj["piece length"]:torrentObj["length"] % torrentObj["piece length"]
        if(!requestedPieces.has(pieceIndex)){
            requestedPieces.set(pieceIndex,{"Blocks":Array.from({length:Math.ceil(pieceLength/(16*1024))},
            ()=>{
            let block = {"index":blockIndex,"status":"YTR","peer":null,"requestedTime":null}
            blockIndex += 16*1024
            return block
            }),
            "piece":Buffer.alloc(pieceLength),
            "numReceived":0
            })
        }   let needNewPiece = false
            while(peerPool.get(peerkey).currentBlocks.size<Math.min(MAX_BLOCKS,Math.ceil(pieceLength/(16*1024)))){
                let i = requestBlock(pieceIndex,socket,peerkey)
                if(i!=1){
                    needNewPiece = true
                    break
                }
            }
            if(needNewPiece){
                setImmediate(()=>{requestPiece(socket,peerkey)})
            }
            
}
}
function requestBlock(pieceIndex,socket,peer){

    let blockNo = requestedPieces.get(pieceIndex).Blocks.findIndex(block =>{return block.status == "YTR"})
    if(blockNo==-1){
        return -1
    }
    if(peerPool.get(peer)["peerChoking"] == true ){
        return -1
    }
    let pieceLength = pieceIndex <torrentObj["pieces"].length-1? torrentObj["piece length"]:torrentObj["length"] % torrentObj["piece length"]
    let offset = requestedPieces.get(pieceIndex)["Blocks"][blockNo].index
    let bufferLen = pieceLength - offset < 16*1024? pieceLength - offset:16*1024
    let lenbuffer  = Buffer.from([0,0,0,13])
    let idBuffer = Buffer.from([6])
    let indexBuffer = Buffer.alloc(4)
    indexBuffer.writeUint32BE(pieceIndex)
    let offsetBuffer = Buffer.alloc(4)
    offsetBuffer.writeUInt32BE(offset)
    let blocklengthBuffer = Buffer.alloc(4)
    blocklengthBuffer.writeUint32BE(bufferLen)
    socket.write(Buffer.concat([lenbuffer,idBuffer,indexBuffer,offsetBuffer,blocklengthBuffer]))
    requestedPieces.get(pieceIndex)["Blocks"][blockNo].status = "Requested"
    requestedPieces.get(pieceIndex)["Blocks"][blockNo].requestedTime = Date.now()
    requestedPieces.get(pieceIndex)["Blocks"][blockNo]["peer"]= peer
    peerPool.get(peer).currentBlocks.add(`${pieceIndex}:${blockNo}`)
    return 1
}

function retrieveRequestedBlocks(peerid){
for(let [pieceIndex,pieceInfo] of requestedPieces){
    for(let block of pieceInfo.Blocks){
      if(block.peer == peerid){
        block.status = "YTR"
        block.peer = null
        block.requestedTime = null
        let newPeer = 0
        for(let p of availabilityMap[pieceIndex]){
        if(peerPool.get(p).peerChoking == false && activePeers.has(p)){
            newPeer =  p
        }
    }
    if(newPeer){
        requestBlock(pieceIndex,activePeers.get(newPeer)["socket"],newPeer)}
    }}
}
peerPool.get(peerid).currentBlocks.clear()
}
function assignPiece(peerkey){
    
    let availablePieces = peerPool.get(peerkey)["availablePieces"]
    for (let [index, pieceInfo] of requestedPieces) {
        if (
            availablePieces.includes(index) &&
            pieceInfo.Blocks.some(b => b.status === "YTR" && b.peer === null)
        ) {
            return index;
        }
    }
    let minPeers = Infinity
    let pieceSelected = -1
    for(let i of availablePieces){
           if(!havePiece(i,bitfield) && (!requestedPieces.has(i) || requestedPieces.get(i).Blocks.some(block => block.status === "YTR"))){
            if(availabilityMap[i].size<minPeers){
            pieceSelected = i
            minPeers = availabilityMap[i].size
        }
        }
    }
    //console.log("assignPiece called by", peerkey, "selected piece", pieceSelected, "current requested", [...requestedPieces.keys()]);
    return pieceSelected
}
 function createBitfield(){
    let numBytes = Math.ceil(torrentObj.pieces.length/8)
    bitfield = Buffer.alloc(numBytes,0)
 }
 function sendBitfield(socket){
    let lenbuffer = Buffer.alloc(4)
    lenbuffer.writeUInt32BE(bitfield.length+1)
    let idBuffer = Buffer.from([5])
    socket.write(Buffer.concat([lenbuffer,idBuffer,bitfield]))
 }
 function setBitfield(index){
  let byteNo = Math.floor(index/8)
  let byteIndex = index % 8
  bitfield[byteNo] = bitfield[byteNo] | masks[byteIndex]
 }
 
function addAvailablePieces(peerBitfield,socket,peerkey){
    let numBytes = Math.ceil(torrentObj.pieces.length/8)
    let itr = 0
    while(itr < numBytes){
        if((~bitfield[itr] & peerBitfield[itr]) !=0){
           if(!peerPool.get(peerkey)["amInterested"]){ 
            peerPool.get(peerkey)["amInterested"] = true
            sendInterested(socket)
        }
            let byte = peerBitfield[itr]
            for(let j=0;j<8;++j){
                if(itr*8+j > torrentObj.pieces.length) break;
                if((byte & masks[j])==masks[j]){
                    peerPool.get(peerkey)["availablePieces"].push(itr*8+j)
                    availabilityMap[itr*8+j].add(peerkey)
                }}
            }
            itr+=1
            continue;

}
}

function checkForStalledBlocks(){
    const now = Date.now()
    let potentialStalledpeers = new Set()
    for(let [index,pieceInfo] of requestedPieces){
        let requestedBlocks = pieceInfo.Blocks.filter((block)=>block.status === "Requested")
        for(let requestedBlock of requestedBlocks){
            if(now - requestedBlock.requestedTime > 15*1000){
                requestedBlock.status = "YTR"
                requestedBlock.requestedTime = null
                let peer = requestedBlock.peer
                requestedBlock.peer = null
                potentialStalledpeers.add(peer)
                retryPiece(index)
        }
    }
}
for(let peer of potentialStalledpeers){
    checkForStalledPeer(peer)
}
}
function retryPiece(index){
    if(requestedPieces.has(index)){
        let newPeer = 0
    for(let p of availabilityMap[index]){
        if(peerPool.get(p).peerChoking == false && activePeers.has(p)){
            newPeer =  p
            break;
        }
    }
    if(newPeer){
    requestBlock(index,activePeers.get(newPeer)["socket"],newPeer)
}
}
}
function checkForStalledPeer(peer){
    const now = Date.now()
    if(!activePeers.has(peer)){ 
        return
    }
    if(now-activePeers.get(peer)["last seen"]>2*60*1000){
        activePeers.get(peer).socket.end()
        clearInterval(activePeers.get(peer)["keepAliveId"])
        activePeers.delete(peer) // Implement a disconnect peer for proper handling. we need to reset peerPool object also
        //console.log("Disconnected due to stalling",peer)
    }else{
        //console.log("no problem with ",peer)
        if(!peerPool.get(peer)["peerChoking"]){
        requestPiece(activePeers.get(peer).socket,peer)}
    }
}
function havePiece(index,bf){
    let byteNo = Math.floor(index/8)
    let byte = bf[byteNo]
    let byteIndex = index%8
    if((byte & masks[byteIndex])==masks[byteIndex]){
        return true
    }else{
    return false
}
 }

 function sendInterested(socket){
    let lenbuffer = Buffer.from([0,0,0,1])
    let idBuffer = Buffer.from([2])
    let sendBuffer = Buffer.concat([lenbuffer,idBuffer])
    socket.write(sendBuffer)
 }
  function sendNotInterested(socket){
    let lenbuffer = Buffer.from([0,0,0,1])
    let idBuffer = Buffer.from([3])
    let sendBuffer = Buffer.concat([lenbuffer,idBuffer])
    socket.write(sendBuffer)
 }
 function getPayload(payloadlength,dataBuffer){
    let payload = dataBuffer.subarray(0,payloadlength) // try to do this with offset
    if(payload.length!=payloadlength){
        return {"complete":false}
    }else{
        return {"complete":true,"payload":payload}
    }
 }
 function getLength(data){
   
        let lengthBuffer = data.subarray(0,4)
        if(lengthBuffer.length != 4){
            return {"complete":false,"length":lengthBuffer.length}
    }else{
        let length = (lengthBuffer[0] << 24) + (lengthBuffer[1] << 16) +(lengthBuffer[2] << 8) + lengthBuffer[3]
        return {"complete": true,"length":length} 
    }
 }   
 function keepAlive(peer,socket){

 let buf = Buffer.alloc(4)
 buf.writeUint32BE(0)   
 socket.write(buf)

 }
function validateHandshake(buffer){
    let prtstr = buffer.subarray(1,20).toString('utf-8')
    let ihash = buffer.subarray(28,48)
    let pid = buffer.subarray(49,68).toString("utf-8")
    if(prtstr == "BitTorrent protocol" && ihash.equals(info_hash)==true){
        return {"Valid":true,"pid":pid}
    }else{
        //console.log("invalid")
        return {"Valid":false,"pid":null}
    }
}
function sendHave(index){
    let lenBuffer = Buffer.from([0,0,0,5])
    let idBuffer = Buffer.from([4])
    let indexBuffer = Buffer.alloc(4)
    indexBuffer.writeUInt32BE(index)
    let msgBuffer = Buffer.concat([lenBuffer,idBuffer,indexBuffer])
    for(let [key,val] of activePeers){
        val.socket.write(msgBuffer)
    }
}
function shuffleArray(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]]; // Swap elements
    }
    return arr;
}
function hasAnyPiece(bitfield) {
    for (let i = 0; i < bitfield.length; i++) {
        if (bitfield[i] !== 0) return true;
    }
    return false;
} 
function hand_shake(socket){
    let prtstrlen = Buffer.from([19])
    let prtstr = Buffer.from("BitTorrent protocol")
    let reserved = Buffer.alloc(8,0)
    let ihash  = info_hash
    let pid = Buffer.from(peer_id)
    let hand_shake_buffer = Buffer.concat([prtstrlen,prtstr,reserved,ihash,pid])
    socket.write(hand_shake_buffer)
}
module.exports = {start}