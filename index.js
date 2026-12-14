const express = require('express')
const app = express()
const server = require('http').createServer(app);
const PORT = process.env.PORT || 3000;
const path = require('path');

const WebSocket = require('ws');
const wss = new WebSocket.Server({ server: server });

let playerMap = new Map();
let roomMap = new Map();

wss.on('connection', function connection(ws, request) {
    console.log("Connection received");
    ws.on('message', function incoming(message) {
        const jsonMsg = JSON.parse(message);
        const payloadEvent = jsonMsg.event;

        switch (payloadEvent) {
            case "identity":
                // Create a new player ID
                let createdPlayerId = Math.floor(10000 + Math.random() * 90000);

                if (playerMap.size > 0) {
                    while ([...playerMap.entries()].find(player => player.id == createdPlayerId)) {
                        createdPlayerId = Math.floor(10000 + Math.random() * 90000);
                    }
                }

                playerMap.set(ws, {
                    "id": createdPlayerId, 
                    "name": jsonMsg.data.name, 
                    "ws": ws, 
                    "room": null, 
                    "words": []
                });

                ws.send(JSON.stringify({ "event": "identity", "data": { "message": "ack" } }));
                break;
            case "requestRoom":
                if (playerMap.get(ws).room == null) {
                    let createdRoomId = Math.floor(10000 + Math.random() * 90000);
                    while (roomMap.has(createdRoomId)) {
                        createdRoomId = Math.floor(10000 + Math.random() * 90000);
                    }

                    // Create room
                    roomMap.set(createdRoomId, {
                        "id": createdRoomId, 
                        "players": [playerMap.get(ws)]
                    });

                    // Set room of player
                    playerMap.get(ws).room = roomMap.get(createdRoomId);
                }

                ws.send(JSON.stringify({
                    "event": "requestRoom", 
                    "data": { "room": playerMap.get(ws).room.id }
                }));
                break;
            case "enterRoom":
                const roomNumber = jsonMsg.data.room.id;
                if (!roomMap.get(roomNumber)) {
                    ws.send(JSON.stringify({
                        "event": "enterRoom", 
                        "data": {
                            "room": roomNumber, 
                            "status": "fail", 
                            "message": "Room not found."
                        }
                    }));
                } else {
                    // Remove old room
                    const oldRoomId = playerMap.get(ws).room.id;
                    roomMap.delete(oldRoomId);

                    // Add player into current room
                    roomMap.get(roomNumber).players.push(playerMap.get(ws));

                    // Make sure player object is aware of the room it is now in
                    playerMap.get(ws).room = roomMap.get(roomNumber);
                    console.log(`Room entered: ${roomNumber}`)

                    // Notify entry into room
                    ws.send(JSON.stringify({
                        "event": "enterRoom", 
                        "data": {
                            "room": roomNumber, 
                            "status": "success", 
                            "message": "Room entered."
                        }
                    }));

                    // Clear recorded words for both players
                    for (let i = 0; i < roomMap.get(roomNumber).players.length; i++) {
                        roomMap.get(roomNumber).players[i].words = [];
                    }

                    // Send information to the players
                    // Notify both players in the room that the game is ready
                    const roomPlayers = roomMap.get(roomNumber).players;
                    const roomPlayerData = roomPlayers.map(player => {
                        return {
                            "id": player.id, 
                            "name": player.name, 
                            "words": player.words
                        }
                    });
                    
                    for (let i = 0; i < roomPlayers.length; i++) {
                        let roomCompletePayload = {
                            "event": "roomComplete", 
                            "data": {
                                "room": { "id": roomNumber, "players": roomPlayerData }
                            }
                        }
                        roomCompletePayload.data.yourID = playerMap.get(roomPlayers[i].ws).id;
                        roomPlayers[i].ws.send(JSON.stringify(roomCompletePayload));
                    }
                }
                break;
            case "guessWord":
                // Record word
                const word = jsonMsg.data.word.toLowerCase().trim();
                playerMap.get(ws).words.push(word);

                // Acknowledge word
                ws.send(JSON.stringify({ "event": "identity", "data": { "message": "ack" } }));

                // Alert the partner of the guess
                const playerId = playerMap.get(ws).id;
                const roomIdOfPlayer = playerMap.get(ws).room.id;
                const roomOfPlayer = roomMap.get(roomIdOfPlayer);
                const playersInRoom = roomOfPlayer.players;
                for (let i = 0; i < playersInRoom.length; i++) {
                    // Do not send message to the player who made the guess
                    if (playersInRoom[i].id == playerId) { continue; }

                    playersInRoom[i].ws.send(JSON.stringify({
                        "event": "partnerGuessedWord", 
                        "data": {
                            "message": "The partner has guessed a word."
                        }
                    }));
                }
                
                // Show words of both partners after guesses are finished
                let playerWordCounts = playersInRoom.map(player => player.words.length);
                if (playerWordCounts[0] == playerWordCounts[1]) {
                    const updatedPlayerData = playersInRoom.map(player => {
                        return {
                            "id": player.id, 
                            "name": player.name, 
                            "words": player.words
                        }
                    });

                    for (let i = 0; i < playersInRoom.length; i++) {
                        playersInRoom[i].ws.send(JSON.stringify({
                            "event": "bothPartnersGuessed", 
                            "data": {
                                "message": "Both players are finished with their guesses.", 
                                "players": updatedPlayerData, 
                                "yourId": playerMap.get(playersInRoom[i].ws).id
                            }
                        }));
                    }
                }
                break;
        }
    });

    ws.on('close', () => {
        roomMap.delete(playerMap.get(ws).room.id);
        playerMap.delete(ws);
    })
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/results', (req, res) => {
    const { roomToWatch } = req.query;
    const mappedRoom = roomMap.get(parseInt(roomToWatch));
    if (mappedRoom) {
        const mappedRoomPlayers = mappedRoom.players;
        const resultJSON = mappedRoomPlayers.map(player => {
            return {
                "name": player.name, 
                "words": player.words
            }
        });
        res.send(resultJSON);
    } else {
        res.status(404).json({ error: 'Not Found' });
    }
});

server.listen(PORT, () => console.log(`Lisening on port ${PORT}`))