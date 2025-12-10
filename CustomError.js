class NotBencode extends Error{
    constructor(message){
        super(message)
        this.name = "NotBencode"
    }
}

module.exports = {NotBencode}