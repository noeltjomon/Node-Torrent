const torrentParser = require('./torrentParser.js')
const fs = require('node:fs')
const path = require('node:path')
const process = require('process')
const CLIManager = require('./CLIManager.js')
let torrentObj = torrentParser.torrentObj
let fileIndexes = []
let CLI = new CLIManager.CLI()
function initializeFiles(){
    CLI.centreTitle("FILES",'=')
    if(torrentObj.hasOwnProperty('files')){
        initializeMultipleFiles()
    }else{
        initializeSingleFile()
    }
    CLI.showFiles(path.resolve('./',torrentObj.name))

}
function initializeSingleFile(){
    fs.writeFileSync('./' + torrentObj["name"], Buffer.alloc(torrentObj["length"]));
    let fullpath = './'+torrentObj["name"]
    let offset = 0
    fileIndexes.push({"path":fullpath,"length":torrentObj['length'],"startOffset":offset,"endOffset":offset+torrentObj['length']})
}
function initializeMultipleFiles(){
let files = torrentObj["files"]
fs.mkdirSync(torrentObj.name,{"recursive":true})
let base = torrentObj.name
let offset = 0
for(let  file of files){
let p = path.resolve('./',base,...file.get('path').slice(0,-1))
if(!fs.existsSync(p)){
    fs.mkdirSync(p,{recursive:true})
}
    let fullpath = path.resolve(p,file.get('path')[file.get('path').length-1])
    try{
    fs.writeFileSync(fullpath,Buffer.alloc(1),{flag:'wx'})}
    catch(e){
        if(e.code != 'EEXIST'){
            throw e
        }
    }
fileIndexes.push({"path":fullpath,"length":file.get('length'),"startOffset":offset,"endOffset":offset+file.get('length')})
offset+=file.get('length')
}
}

function getFileInfo(pieceindex){
 let startindex = pieceindex*torrentObj['piece length']
 let endindex = Math.min(startindex + torrentObj["piece length"],torrentObj["length"]) 
let containedFiles = []
for(let file of fileIndexes){
    if(file.endOffset>startindex && file.startOffset <endindex){
        let startOffset = Math.max(startindex,file.startOffset)
        let endOffset = Math.min(file.endOffset,endindex)
        if(endOffset - startOffset > 0){
        let cFile = {"path":file.path,"length":file.length,"pieceStartOffset":startOffset - startindex,"fileOffset":startOffset - file["startOffset"],"segmentLength":endOffset-startOffset}
        containedFiles.push(cFile)
    }
    if(endindex <= file.startOffset ){
        break;
    }

    }
}
return containedFiles
}
module.exports = {initializeFiles,getFileInfo}
