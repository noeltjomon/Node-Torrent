const torrentParser = require('./torrentParser.js')
const http = require('http')
const https = require('https')
const crypto = require('node:crypto')
const udp = require('node:dgram')

const bencodeParser = require('./bencodeDecoder.js')
const querystrings = require("querystring")
const torrentObj = torrentParser.torrentObj
const announce = torrentObj.announce;
const announcelist = torrentObj['announce-list'];
let trackers = []
let peerPool = new Map()
let peerId = getPeerId()

if(announce){
trackers.push(parseAnnouncer(announce))}
const PROTOCOL_ID = 0x41727101980n
const LISTENING_PORT = 6881
if(announcelist){
for(let url of announcelist){
    if(typeof url == "string"){    
    let tracker = parseAnnouncer(url)
    trackers.push(tracker)}
    else if(typeof url == "object"){ //Handle two tiers in trackers object
        for(let iurl of url){
            let tracker = parseAnnouncer(iurl)
            trackers.push(tracker)
        }
    }
}
}

let numtrackers = trackers.length
async function getPeerPool(){
        let promises  = []
        let itr = 0
    let paramObj = {
    "peer_id":peerId,
    "port":LISTENING_PORT,
    "uploaded":0,
    "downloaded":0,
    "left":torrentObj.length,
    "compact":1,
    "event":"started"
}
   
    while(itr<numtrackers){
        let tracker = trackers[itr]
        if(tracker.method == "udp"){
            promises.push(connectUDPTracker(tracker.url,itr,paramObj))
        }
        if(tracker.method == "http"){
            promises.push(connectTracker(tracker.url,http,itr,paramObj))
        }else if(tracker.method == "https"){
            promises.push(connectTracker(tracker.url,https,itr,paramObj))
        }
        itr+=1
    }
    await Promise.all(promises)
    //console.log("Peer Pool Size",peerPool.size)
    return peerPool
    }
    
    


function connectTracker(url,method,index,paramObj){
    let handled = false
    return new Promise((resolve,reject)=>{
let params = getParams(paramObj)
    let parsed = new URL(url)
    let options = {
            hostname:parsed.hostname,
            port:parsed.port,
            path:parsed.pathname+"?"+params,
            method:"GET",
            headers:{
                'Host':parsed.hostname,
                'User-Agent': 'Node-Torrent-1.0.0.0',
                'Connection': 'close',
            }
    }
    //console.log(`Making tracker request to: ${parsed.protocol}//${parsed.hostname}:${parsed.port || (parsed.protocol === 'https:' ? 443 : 80)}${parsed.pathname}?${params}`);
    let buffer = Buffer.alloc(0)
    let request = method.request(options,(res)=>{
        res.on('data',(data)=>{
            buffer = Buffer.concat([buffer,data])

        })
        res.on('end',()=>{
            try{
            let resobj =  bencodeParser.decodeBencode(buffer,0).val
            let keys = ["complete","downloaded","interval","min interval"]
            for(let key of keys){
                trackers[index][key] = resobj.get(key)
            }
            
            if(resobj.has("peers")){
                let peers = parsePeers(resobj.get("peers"))
                for(let peer of peers){
                    if(!(peerPool.has(peer.ip+':'+peer.port))){
                        peerPool.set(peer.ip+':'+peer.port,peer)
                    }
                }
            }
            trackers[index]["retrytime"] = trackers[index]["interval"]
            trackers[index]["consecutiveFailures"] = 0
            }
            catch(error){
                  //console.log(error.message,"Tracker failed")
                    //remove trackers whose address can't be resolved error ENOTFound
                    if(!handled){
                    badTracker(index)
                    handled = true}
                }   
                
            
            delete paramObj.event    
            if(trackers[index]["status"] == "enabled"){
             let timerid = setTimeout(()=>{connectTracker(url,method,index,paramObj)}, trackers[index]["retrytime"] * 1000)
             trackers[index]["timerid"] = timerid}
             //console.log(url)
             resolve()
        })
    })
    request.setTimeout(7000)
    request.on('socket',(socket)=>{
        socket.setTimeout(7000)
        socket.on('timeout',()=>{
            //console.log("socket Timeout")
                if(!handled){
                    badTracker(index)
                    handled = true}    
                            resolve()
            request.destroy()
        })
    })
    request.on('timeout',()=>{ //set proper timeouts
        //console.log("Tracker timeout")
            if(!handled){
                    badTracker(index)
                    handled = true} 
                            resolve()
        request.destroy()
    })
    request.on('error',(err)=>{
                if(!handled){
                    badTracker(index)
                    handled = true}
                    if(trackers[index]["status"] == "enabled"){
             let timerid = setTimeout(()=>{connectTracker(url,method,index,paramObj)}, trackers[index]["retrytime"] * 1000)
             trackers[index]["timerid"] = timerid}
        resolve() // use reject here to remove invalid trackers from the pool
    })

    request.end()
    })
    
}
function badTracker(index){
        if(trackers[index]["consecutiveFailures"] != 0){
                    trackers[index]["consecutiveFailures"] +=1
                    trackers[index]["retrytime"] = trackers[index]["retrytime"]*2
                }
                    else{
                    trackers[index]["consecutiveFailures"] = 1 
                    trackers[index]["retrytime"] = 5*60
                    }
                    if(trackers[index]["consecutiveFailures"]>=5){
                        trackers[index].status = "disabled"
                    }
}
function connectUDPTracker(url,index,paramObj){
    return new Promise((resolve, reject)=>{
        let udpsocket = udp.createSocket('udp4')
    let parsedUrl = new  URL(url)
    let transactionId = crypto.randomBytes(4)
    let actionId = Buffer.from([0,0,0,0])
    let protocolBuffer = Buffer.alloc(8)
    let connectionId 
    protocolBuffer.writeBigUInt64BE(PROTOCOL_ID) //const PROTOCOL_ID = 0x41727101980n
    let port = parsedUrl.port || 1337
    udpsocket.send(Buffer.concat([protocolBuffer,actionId,transactionId]),port,parsedUrl.hostname)
    trackers[index]["transactionId"] =  transactionId
    let timeout = setTimeout(()=>{
        udpsocket.close()
        resolve()
        //console.log("udp socket timeout")
    },6000)
    udpsocket.on('message',(msg,rinfo)=>{
           let resAction = msg.readUint32BE(0)
           let resTransactionId = msg.subarray(4,8)
           if(!transactionId.equals(resTransactionId)){
            //console.log("transaction id didn't match")
            return
           }
           switch(resAction){
            case 0:  
                     connectionId = msg.subarray(8,16)
                     let msgBuffer = Buffer.alloc(98)
                     let paramBuffer = makeUDPAnnounceMsg(paramObj,paramObj.event)
                     connectionId.copy(msgBuffer,0)
                     msgBuffer.writeUint32BE(1,8)
                     transactionId = crypto.randomBytes(4)
                     transactionId.copy(msgBuffer,12)
                     paramBuffer.copy(msgBuffer,16)
                     udpsocket.send(msgBuffer,port,parsedUrl.hostname)
                     break;
            case 1:
                    //console.log(parsedUrl.hostname,msg)
                    let peers = parsePeers(msg.subarray(20))
                    for(let peer of peers){
                    if(!(peerPool.has(peer.ip+':'+peer.port))){
                        if(peer.hasOwnProperty('ip'))
                        peerPool.set(peer.ip+':'+peer.port,peer)
                    }}
                    clearTimeout(timeout)
                    resolve()
                    udpsocket.close()
                    break;
            case 3:
                    
                    //console.log(msg.toString('utf-8'))
           }
    })
    udpsocket.on('error',(err)=>{
        resolve()
        //console.log(`${parsedUrl.host} disconnected due to error` )
    })
    udpsocket.on('close',()=>{
        resolve()

    })
    })
   
}
function parseAnnouncer(url){
    let tracker = {}
    let method = url.slice(0,url.indexOf(":"))
    tracker["method"] = method
    tracker["url"] = url
    tracker["consecutiveFailures"] = 0
    tracker["retrytime"] = 5*60
    tracker["status"] = "enabled"
    return tracker
}
function getParams(paramObj){
let params = querystrings.encode(paramObj);
params = "info_hash="+URLEncode(torrentObj.info_hash)+"&"+params
return params
}
/*16      20-byte string  info_hash
36      20-byte string  peer_id
56      64-bit integer  downloaded
64      64-bit integer  left
72      64-bit integer  uploaded
80      32-bit integer  event
84      32-bit integer  IP address
88      32-bit integer  key
92      32-bit integer  num_want
96      16-bit integer  port
98*/
function makeUDPAnnounceMsg(paramObj,event){
if(event){
    event = 2
}else{
    event = 0
}    
let buffer = Buffer.alloc(82)
torrentObj.info_hash.copy(buffer,0)
buffer.write(peerId,20)
buffer.writeBigUInt64BE(0n,40)
buffer.writeBigInt64BE(BigInt(torrentObj.length),48)
buffer.writeBigInt64BE(0n,56)
buffer.writeUint32BE(event,64)
buffer.writeInt32BE(-1,76)
buffer.writeUInt16BE(LISTENING_PORT,80)
return buffer
}
function getPeerId(){
    let id = "-NTJ001-"
    Array.from(crypto.getRandomValues(new Uint8Array(12))).forEach((number)=>{
        id = id+String.fromCharCode(65+number%26);
    })
    return id
}
function parsePeers(peers){

let peersList = []
if(Buffer.isBuffer(peers)){
let itr = 0
let len = peers.length
while(itr < len){
    let peer = {}
    let ip = peers.subarray(itr,itr+4).join(".")
    let portf= peers[itr+4]
    let ports = peers[itr+5]
    peer["ip"] = ip
    peer["port"] = String(portf << 8 | ports)
    peer["amChoking"] = true
    peer["peerChoking"] = true
    peer["amInterested"] = false
    peer["peerInterested"] = false
    peer["availablePieces"] = []
     peer["status"] = "Not Connected"
    peer["last seen"] = null
    peer["pid"] = null
    peer["socket"] = null
    peer["keepAliveId"] = null
    peer["consecFailures"] = 0
    peer["currentBlocks"] = new Set()
    peersList.push(peer)
    itr = itr+6
}}
else if(Array.isArray(peers)){
    for(let dict of peers){
        let ipBuffer = dict.get('ip'); // IP is often a Buffer too, or string
        let ip = ipBuffer.toString('ascii');
        let port = dict.get('port')
        let peer = {}
        peer["ip"] = ip
    peer["port"] = port
    peer["amChoking"] = true
    peer["peerChoking"] = true
    peer["amInterested"] = false
    peer["peerInterested"] = false
    peer["availablePieces"] = []
    peer["status"] = "Not Connected"
    peer["last seen"] = null
    peer["pid"] = null
    peer["socket"] = null
    peer["keepAliveId"] = null
    peer["consecFailures"] = 0
    peer["currentBlocks"] = new Set()
    peersList.push(peer)
    }
}
return peersList

}
function URLEncode(buffer){
    let str = ""
    buffer.forEach((byte)=>{
        str = str+"%"+byte.toString(16).padStart(2,'0').toUpperCase()
    })
    return str
}
module.exports = {peerPool,getPeerPool,"torrentObj":torrentObj,"peerId":peerId}
