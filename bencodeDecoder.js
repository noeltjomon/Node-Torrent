const process = require("process");
const util = require("util");
const fs = require('fs')
const buffer = require('node:buffer')
const customError = require('./CustomError.js')

var level = 0 //Handle the global variable problem
var infoEnd = -1
var infoStart = -1
function decodeBencode(bencodedValue,start) {
  // Check if the first character is a digit
    let ch = bencodedValue[start]
    let  NaN = true
      if(ch >= 0x30 && ch<=0x39){
        NaN = false
      }
      if (!NaN) {
        let temp = decodeString(bencodedValue,start)
        return {val:temp.s,l:temp.l,infoStart,infoEnd};
      } else {
        switch(bencodedValue[start]){
          case 0x69:let temp = decodeInt(bencodedValue,start)
            return {val:temp.n,l:temp.l,infoStart,infoEnd}
          case 0x6c:let temp1 = decodeList(bencodedValue,start)
            return {val:temp1.list,l:temp1.itr,infoStart,infoEnd}
          case 0x64:let temp2 = decodeDictionary(bencodedValue,start)
                      return {val:temp2.val,l:temp2.l,infoStart,infoEnd};
          default: throw new customError.NotBencode("Data is not in Bencode")

        }
      }
}
function decodeString(bencodedValue,start){

 const firstColonIndex = bencodedValue.indexOf(0x3A,start);
    if (firstColonIndex === -1) {
      throw new Error("Invalid encoded value");
    }
    let length = Number(bencodedValue.subarray(start,firstColonIndex).toString('utf8'))
    let str = bencodedValue.subarray(firstColonIndex + 1,firstColonIndex+1+length)

    return {s:str,l:firstColonIndex  +length,"info":false}; // Handle incorrect length
}
function decodeInt(bencodedValue,start){

              let numberString = bencodedValue.subarray(start+1,bencodedValue.indexOf(0x65,start)).toString('utf8') 
              // Handle missing e
              if(!isNaN(numberString)){
                var number = Number(numberString)
              }else{
                throw new Error("Invalid encoded value")
              }
              
              return {n:number,l:bencodedValue.indexOf('e',start)}
}
function decodeList(bencodedValue,i = undefined){
  let list = []
  let itr = 1
  if(i){
  itr = i+1}
  level+=1
  while(bencodedValue[itr]!=0x65){
    let Nan = true
    if (bencodedValue[itr]>=0x30 && bencodedValue[itr]<=0x39){
        Nan = false
    }
    if(!Nan){
        let temp = decodeString(bencodedValue,itr)
        list.push(temp.s)
        itr = temp.l+1
    }else if(bencodedValue[itr]=== 0x69){
      let temp = decodeInt(bencodedValue,itr)
      list.push(temp.n)
      itr = temp.l+1
    }else if(bencodedValue[itr] === 0x6c){
        temp = decodeList(bencodedValue,itr)
        itr = temp.itr + 1
        list.push(temp.list)
    }else if(bencodedValue[itr] === 0x64){
       temp = decodeDictionary(bencodedValue,itr)
       itr = temp.l +1
       list.push(temp.val)
    }
  }
  level-=1
  return {list,itr}
}
function decodeDictionary(bencodedValue,start){
  let dict = new Map()
  let itr = start+1
  level +=1
  let infodict = false
  while(bencodedValue[itr] != 0x65){
    temp = decodeString(bencodedValue,itr)
    itr = temp.l+1
    let key = temp.s.toString('utf8')
    if(key == "info" && level == 1){
      infoStart = temp.l+1
    }
    temp = decodeBencode(bencodedValue,itr);
    dict.set(key,temp.val)
    itr = temp.l+1

    if(key == "info" && level ==1){
    infoEnd = itr
    infoendevaluated = true
  }
  }
  
    level-=1

  return {val:dict,l:itr}
}

module.exports = {decodeBencode,"iStart":infoStart,"iEnd":infoEnd}
