const process = require('process')
const fs = require('fs')
const path = require('path')

let fileLevel = 0
class CLI{
    constructor(total=0){
        this.total = total
        this.dpFirstTime = true
        this.updateFirstTime = true
        this.connected = 0
        this.swarm = 0    
    }

 showDownloadProgress(completed){
    /* process.stdout.write('\x1b[2K')
    process.stdout.write('\r') */

    if(this.dpFirstTime)
    process.stdout.write(`\x1b[33mProgress: \x1b[37m${((completed/this.total)*100).toFixed(2)}%`)
    else{
        process.stdout.write('\r')
        process.stdout.write('\x1b[10C')
        process.stdout.write('\x1b[0J')
        process.stdout.write(`${((completed/this.total)*100).toFixed(2)}%`)
    }
    if(completed == this.total){
        process.stdout.write('\n\x1b[32mDownload Complete\x1b[37m')
        process.stdout.write(`\x1b[1A`)
    }
    this.dpFirstTime = false
}
padRight(str,len){
    str = String(str)
    let paddedstr = str + ' '.repeat(len-str.length)
    return paddedstr
}
displayTorrentInfo(obj){
    //.log(obj)
    this.centreTitle("Torrent info","=")
    process.stdout.write(`Name: ${obj.name}\n`)
    process.stdout.write(`Created By: ${obj["created by"]}\n`)
    process.stdout.write(`Description: ${obj["comment"]}\n`)
    if(obj["creation date"]){
    process.stdout.write(`Creation Date: ${new Date(obj["creation date"]*1000)}\n`)}
    process.stdout.write(`Info Hash: ${obj["info_hash"].toString('hex')}\n`)
    process.stdout.write(`Length: ${(obj.length/(1024*1024)).toFixed(3)}MB\n`)
    process.stdout.write(`Number of pieces: ${obj.pieces.length}\n`)
    process.stdout.write(`Piece length: ${(obj["piece length"]/1024).toFixed(3)}KB\n`)
    if(obj.hasOwnProperty('announce-list')){
    process.stdout.write(`Number of trackers: ${obj["announce-list"].length+1}\n`)}
    else{
       process.stdout.write(`Number of trackers: ${1}\n`) 
    }
    this.footer("=")
}
updatePeers(swarm,connected){

if(this.updateFirstTime){
process.stdout.write(`Swarm Size: ${swarm}\n`)
process.stdout.write(`Connected: ${connected}\n`) //Connected starts at 33 swarm starts at 12
this.showDownloadProgress(0)
this.updateFirstTime = false
}else{
    process.stdout.write(`\x1b[2A`)
    process.stdout.write('\r')
    process.stdout.write('\x1b[12C')
    if(swarm!=undefined&&swarm!=this.swarm){
    process.stdout.write('\x1b[0K')
    process.stdout.write(String(swarm))
    this.swarm = swarm}
    process.stdout.write(`\x1b[1B`)
    process.stdout.write('\r')
    process.stdout.write('\x1b[11C')
    if(connected!=undefined&&connected!=this.connected){
    process.stdout.write('\x1b[0K')
    process.stdout.write(String(connected))
    this.connected = connected
    }
    process.stdout.write('\x1b[1B')
}
}
 displayDirectory(fpath,last = []){
   let filestat =   fs.readdirSync(fpath,{withFileTypes:true})
    let length = filestat.length
    let itr = 0
    let padding = ''
    for(let ele of last){
        if(!ele){
            padding += '|  '
        }else{
            padding += '   '
        }
    }
    while(itr<length){
        let symbol 
        if(itr!=length-1){
            symbol = `${padding}\u251C\u2500\u2500`}
        else
            symbol = `${padding}\u2514\u2500\u2500`
        if(filestat[itr].isDirectory()){
            process.stdout.write(`\x1b[33m${symbol} ${filestat[itr].name}/\x1b[37m\n`)
            if(itr!=length-1)
            this.displayDirectory(path.resolve(fpath,filestat[itr].name),[...last,false])
            else{
                this.displayDirectory(path.resolve(fpath,filestat[itr].name),[...last,true])
            }
        }else{
            process.stdout.write(`${symbol} ${filestat[itr].name}\n`)
        }   
    itr+=1
 }   }

 showFiles(fpath,symbol='='){
    if(fs.statSync(fpath).isDirectory()){
        process.stdout.write(`\x1b[33m${path.basename(fpath)}\n\x1b[37m`)
        this.displayDirectory(fpath,[true])
    }else{
        process.stdout.write(`${path.basename(fpath)}\n`)
    }
    let terminalWidth = process.stdout.columns
    let itr = 0
    while(itr<terminalWidth){
        process.stdout.write(symbol)
        itr+=1
    }
    process.stdout.write('\n\n')
 }
centreTitle(word,symbol='-'){
let terminalWidth = process.stdout.columns -2;
let paddlen = Math.ceil(terminalWidth/2)-Math.ceil(word.length/2)
let itr = 0
process.stdout.write('\n')
while(itr<paddlen){
    process.stdout.write(symbol)
    itr+=1
}
process.stdout.write(` \x1b[1m${word} `)
itr+=word.length
while(itr<terminalWidth){
    process.stdout.write(symbol)
    itr+=1
}
process.stdout.write('\n')
}
footer(symbol = '-'){
    let terminalWidth = process.stdout.columns
    let itr = 0
    while(itr<terminalWidth){
        process.stdout.write(symbol)
        itr+=1
    }
    process.stdout.write('\n')
}
}
module.exports = {CLI}