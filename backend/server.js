const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");

const simulateData = require("./simulator");
const detectAnomaly = require("./anomalyDetector");

const app = express();
app.use(cors());

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*"
  }
});

console.log("Server starting...");

io.on("connection", (socket) => {
  console.log("Client connected");
});

setInterval(() => {

  const data = simulateData();
  const alert = detectAnomaly(data);

  const payload = {
    location: data.location,
    pedestrians: data.pedestrians,
    alert: alert
  };

  console.log(payload);

  io.emit("pedestrianData", payload);

}, 3000);

server.listen(5000, () => {
  console.log("Guardian backend running on port 5000");
});