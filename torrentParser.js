"use strict";
const { strict } = require('assert')
const bencodeParser = require('./bencodeDecoder.js')
const crypto = require('crypto')
const fs = require('fs')
const CLIManager = require('./CLIManager.js')
let CLI = new CLIManager.CLI()
function main(){
    //let torrent = fs.readFileSync('./MFSTorrent.torrent')
    //let torrent = fs.readFileSync('./RDRTorrent.torrent')
    //let torrent = fs.readFileSync('./GTATorrent.torrent')
    //let torrent = fs.readFileSync('./sample.torrent')
    //let torrent = fs.readFileSync('./electronics.torrent')
    //let torrent = fs.readFileSync('./multifiletorrent.torrent')
    //let torrent = fs.readFileSync('./music.torrent')
    let torrent = fs.readFileSync('./12 Angry men.torrent')

    let decodeFuncRet = bencodeParser.decodeBencode(torrent,0)
    let decoded = decodeFuncRet.val
    let istart = decodeFuncRet.infoStart
    let iend = decodeFuncRet.infoEnd
    let obj = {}
    const hash = crypto.createHash('sha1') // learn this module
    hash.update(torrent.subarray(istart,iend))
    const infoHashBuffer = hash.digest()
  
    obj["info_hash"] = infoHashBuffer
    let infomap = decoded.get('info') 
    if(decoded.has('announce')){
        obj["announce"] = decoded.get('announce').toString('utf-8')
    }
    if(decoded.has('announce-list')){
        obj["announce-list"] = decoded.get('announce-list').map(tracker => {
            return tracker.toString('utf-8')
        });
    }
    if(decoded.has('created by')){
        obj["created by"] = decoded.get('created by').toString('utf-8')
    }
    if(decoded.has('comment')){
        obj["comment"] = decoded.get('comment').toString('utf-8');
    }
    if(decoded.has("creation date")){
        obj["creation date"] = decoded.get('creation date')
    }
   if (infomap.has('name')){
        obj["name"] = infomap.get("name").toString('utf-8')
    }
    if(infomap.has("piece length")){
        obj["piece length"] = infomap.get("piece length")
    }
    let piecelist = []
    let itr =0
    let pieces = infomap.get("pieces")
    while(itr<pieces.length){
        let piece = pieces.subarray(itr,itr+20)
        itr+=20
        piecelist.push(piece)
    }
        obj["pieces"] = piecelist 
    if(infomap.has("length")){
        obj["length"] = infomap.get("length")
    }else{
        let files =  infomap.get("files")
        let fileitr = 0
        let totalLength = 0
        while(fileitr < files.length){
            let pathitr  = 0
            let path = files[fileitr].get('path')
             totalLength+=files[fileitr].get("length");
            while( pathitr< path.length){
                path[pathitr] = path[pathitr].toString('utf8')
                pathitr+=1
            }
            fileitr+=1
        } 
        obj["length"] = totalLength;
        obj["files"] = files
        
    }
    CLI.displayTorrentInfo(obj)
return obj

}
let torrentObj = main()
module.exports = {torrentObj}
