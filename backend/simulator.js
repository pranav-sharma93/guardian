function random(min,max){
    return Math.floor(Math.random()*(max-min)+min)
}

function simulateData(){

    const hour = new Date().getHours()

    let pedestrians

    if(hour>=7 && hour<=10){
        pedestrians = random(30,60)
    }

    else if(hour>=17 && hour<=20){
        pedestrians = random(50,90)
    }

    else{
        pedestrians = random(5,25)
    }

    return {
        location:"Global Base Network",
        pedestrians:pedestrians
    }
}

module.exports = simulateData