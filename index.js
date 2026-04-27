const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const dotenv = require("dotenv");
const authRoutes = require("./routes/auth");
const { Server } = require("socket.io");
const http = require("http");
const Messages = require("./models/Messages");
const User = require("./models/User");

dotenv.config();
const app = express();

//For render trust proxy
app.set("trust proxy", 1);

const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:5173";
//for render
app.use(
  cors({
    origin: FRONTEND_URL,
    credentials: true,
  }),
);
app.use(express.json());

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: FRONTEND_URL,
    credentials: true,
  },
});

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB connected"))
  .catch((error) => console.error("DB connection error:", error));

app.use("/auth", authRoutes);

//For render health route
app.get("/", (req, res) => {
  res.send("Server is running");
});

//-----------------SOCKET LOGIC ---------------

//  ON is an event listener — it listens for a specific event and runs a callback function when that event occurs.
io.on("connection", (socket) => {
  console.log("User connceted", socket.id);

  //Join Room
  socket.on("join", async (userId) => {
    try {
      const uid = userId.toString();
      console.log("User joined room:", uid);

      socket.join(uid);

      await User.findByIdAndUpdate(userId, {
        isOnline: true,
        socketId: socket.id,
      });

      //  get all online users
      const onlineUsers = await User.find({ isOnline: true }).select("_id");

      //  send initial online users
      socket.emit(
        "onlineUsers",
        onlineUsers.map((u) => u._id.toString()),
      );

      //  notify others
      io.emit("userOnline", uid);
    } catch (error) {
      console.log("Join error:", error);
    }
  });

  //Send message and status
  socket.on("send_message", async (data) => {
    const { sender, receiver, message } = data;
    const senderId = sender.toString();
    const receiverId = receiver.toString();
    console.log("Incoming message:", data);

    try {
      const newMessage = await Messages.create({
        sender,
        receiver,
        message,
        status: "sent",
      });

      // io.to(receiver.toString()).emit("receive_message", newMessage);
      //ALSO send to sender
      io.to(sender.toString()).emit("receive_message", newMessage);

      const receiverUser = await User.findById(receiver);

      if (receiverUser?.socketId) {
        //user is online
        io.to(receiverUser.socketId).emit("receive_message", newMessage);
        newMessage.status = "delivered";
        newMessage.deliveredAt = new Date();
        await newMessage.save();

        // notify sender → double tick
        io.to(sender.toString()).emit("message_status_update", {
          messageId: newMessage._id,
          status: "delivered",
        });

        console.log("Sending delivered update:", newMessage._id);
      } else {
        console.log("Receiver offline");
      }
    } catch (error) {
      console.log("Error saving message", error);
    }
  });

  //Typing events
  socket.on("typing", ({ sender, receiver }) => {
    io.to(receiver.toString()).emit("typing", { sender });
  });

  socket.on("stop_typing", ({ sender, receiver }) => {
    io.to(receiver.toString()).emit("stop_typing", { sender });
  });

  //seen
  socket.on("message_seen", async ({ messageId, sender }) => {
    try {
      const msg = await Messages.findById(messageId);

      if (!msg) return;

      if (msg.status !== "seen") {
        msg.status = "seen";
        msg.seenAt = new Date();
        await msg.save();
      }

      io.to(sender.toString()).emit("message_status_update", {
        messageId,
        status: "seen",
      });
    } catch (error) {
      console.log("Message seen error", error);
    }
  });

  //disconnect
  socket.on("disconnect", async () => {
    try {
      const user = await User.findOne({ socketId: socket.id });

      if (!user) return;
      if (user) {
        user.isOnline = false;
        user.lastSeen = new Date();
        user.socketId = null;
        await user.save();

        io.emit("userOffline", {
          userId: user._id.toString(),
          lastSeen: user.lastSeen,
        });
      }
    } catch (error) {
      console.log("Disconnect error:", error);
    }
  });
});

//----------------APIS----------------------

app.get("/messages", async (req, res) => {
  const { sender, receiver } = req.query;

  if (!sender || !receiver) {
    return res.status(400).json({ message: "Missing sender or receiver" });
  }

  try {
    const messages = await Messages.find({
      $or: [
        { sender, receiver },
        { sender: receiver, receiver: sender },
      ],
    }).sort({ createdAt: 1 });
    res.json(messages);
  } catch (error) {
    res.status(500).json({ message: "Error fetching messages" });
    console.log("Error while fetching message", error);
  }
});

app.get("/users", async (req, res) => {
  const { currentUserId } = req.query;
  try {
    const users = await User.find({ _id: { $ne: currentUserId } });
    res.json(users);
  } catch (error) {
    res.status(500).json({ message: "Error fetching users" });
  }
});

//SERVER

const PORT = process.env.PORT || 5001;

server.listen(PORT, () => console.log("Server running on the PORT:", PORT));
