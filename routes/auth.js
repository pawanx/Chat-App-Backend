const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const dotenv = require("dotenv");
const router = express.Router();
dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET;

router.post("/register", async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ message: "All fields are required." });
  }

  try {
    const existingUser = await User.findOne({ username });

    if (existingUser) {
      return res
        .status(400)
        .json({ message: "User Already Exists.Please login" });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);
    const user = new User({ username, password: hashedPassword });

    await user.save();

    const token = jwt.sign(
      { id: user._id, username: user.username },
      JWT_SECRET,
      { expiresIn: "4h" },
    );
    res.status(201).json({
      token,
      user: {
        username: user.username,
        _id: user._id,
      },
      message: "User Registered successfully.",
    });
  } catch (error) {
    res.status(500).json({ message: "Server error during registration" });
    console.error("REGISTER ERROR:", error);
  }
});

router.post("/login", async (req, res) => {
  const { username, password } = req.body;


  if (!username || !password) {
    return res.status(400).json({ message: "All fields are required." });
  }

  try {
    const user = await User.findOne({ username });
    if (!user) return res.status(404).json({ message: "User not found" });

    const isPasswordMatch = await user.comparePassword(password);
    if (!isPasswordMatch)
      return res.status(400).json({ message: "Invalid Credentials" });

    const token = jwt.sign(
      { id: user._id, username: user.username },
      JWT_SECRET,
      {
        expiresIn: "4h",
      },
    );

    res.status(200).json({
      message: "Login successful.",
      user: {
        username: user.username,
        _id: user._id,
      },
      token,
    });
  } catch (error) {
    res.status(500).json({ message: "Server error while login" });
    console.log("Login error", error);
  }
});
module.exports = router;
