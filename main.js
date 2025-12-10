const GetPeers = require('./GetPeers.js')
const CoordinatePeers = require("./CoordinatePeers.js")
const FileInitialize = require("./FileInitialize.js")
const process = require('process')
const CLIManager = require('./CLIManager.js')
let peerPool;
( async ()=>{
    FileInitialize.initializeFiles()
  process.stdout.write('Fetching peers from trackers...\n')
  await GetPeers.getPeerPool()
  process.stdout.write('Peers fetched...\n\n')
  peerPool = GetPeers.peerPool

  CoordinatePeers.start(peerPool,GetPeers.torrentObj,GetPeers.peerId)
})()

