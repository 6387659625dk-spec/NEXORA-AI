
const express = require("express");
const cors = require("cors");
const OpenAI = require("openai");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const pdfParse = require("pdf-parse");

const app = express();

app.use(cors());
app.use(express.json({ limit: "12mb" }));

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;

const client = new OpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: "https://api.groq.com/openai/v1"
});

// DATABASE MODELS

const User = mongoose.model("User", new mongoose.Schema({
  name: String,
  email: { type: String, unique: true },
  password: String
}, { timestamps: true }));

const Chat = mongoose.model("Chat", new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true
  },
  title: String,
  messages: [{
    role: String,
    content: String,
    createdAt: { type: Date, default: Date.now }
  }]
}, { timestamps: true }));

// AUTHENTICATION

function auth(req, res, next) {
  try {
    const token = req.headers.authorization?.split(" ")[1];

    if (!token) {
      return res.status(401).json({
        error: "Please login first."
      });
    }

    req.user = jwt.verify(token, JWT_SECRET);
    next();

  } catch {
    res.status(401).json({
      error: "Invalid or expired token."
    });
  }
}

// HOME

app.get("/", (req, res) => {
  res.send("NEXORA AI Backend is running!");
});

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    database: mongoose.connection.readyState === 1
      ? "Connected" : "Disconnected"
  });
});

// REGISTER

app.post("/api/auth/register", async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password || password.length < 8) {
      return res.status(400).json({
        error: "Name, email and password (minimum 8 characters) required."
      });
    }

    const cleanEmail = email.toLowerCase().trim();
    const existing = await User.findOne({ email: cleanEmail });

    if (existing) {
      return res.status(409).json({
        error: "Email already registered."
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const user = await User.create({
      name,
      email: cleanEmail,
      password: hashedPassword
    });

    const token = jwt.sign(
      { id: user._id },
      JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.json({
      success: true,
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email
      }
    });

  } catch (error) {
    console.error("Register Error:", error.message);
    res.status(500).json({
      error: "Registration failed."
    });
  }
});

// LOGIN

app.post("/api/auth/login", async (req, res) => {
  try {
    const email = req.body.email?.toLowerCase().trim();
    const { password } = req.body;

    const user = await User.findOne({ email });

    if (!user || !await bcrypt.compare(password || "", user.password)) {
      return res.status(401).json({
        error: "Invalid email or password."
      });
    }

    const token = jwt.sign(
      { id: user._id },
      JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.json({
      success: true,
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email
      }
    });

  } catch (error) {
    console.error("Login Error:", error.message);
    res.status(500).json({
      error: "Login failed."
    });
  }
});

// CURRENT USER

app.get("/api/auth/me", auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("-password");

    if (!user) {
      return res.status(404).json({
        error: "User not found."
      });
    }

    res.json({ user });

  } catch {
    res.status(500).json({
      error: "Could not get user."
    });
  }
});

// CHAT HISTORY

app.get("/api/chats", auth, async (req, res) => {
  try {
    const chats = await Chat.find({
      userId: req.user.id
    }).sort({ updatedAt: -1 });

    res.json({ chats });

  } catch {
    res.status(500).json({
      error: "Could not load chats."
    });
  }
});

// CREATE CHAT

app.post("/api/chats", auth, async (req, res) => {
  try {
    const chat = await Chat.create({
      userId: req.user.id,
      title: req.body.title || "New Chat",
      messages: []
    });

    res.json({
      success: true,
      chat
    });

  } catch {
    res.status(500).json({
      error: "Could not create chat."
    });
  }
});

// OPEN CHAT

app.get("/api/chats/:id", auth, async (req, res) => {
  try {
    const chat = await Chat.findOne({
      _id: req.params.id,
      userId: req.user.id
    });

    if (!chat) {
      return res.status(404).json({
        error: "Chat not found."
      });
    }

    res.json({ chat });

  } catch {
    res.status(500).json({
      error: "Could not load chat."
    });
  }
});

// SAVE MESSAGE

app.post("/api/chats/:id/messages", auth, async (req, res) => {
  try {
    const { role, content } = req.body;

    if (!["user", "assistant"].includes(role) || !content) {
      return res.status(400).json({
        error: "Invalid message."
      });
    }

    const chat = await Chat.findOne({
      _id: req.params.id,
      userId: req.user.id
    });

    if (!chat) {
      return res.status(404).json({
        error: "Chat not found."
      });
    }

    chat.messages.push({ role, content });
    await chat.save();

    res.json({
      success: true,
      chat
    });

  } catch {
    res.status(500).json({
      error: "Could not save message."
    });
  }
});

// RENAME CHAT

app.patch("/api/chats/:id", auth, async (req, res) => {
  try {
    const title = req.body.title?.trim();

    if (!title || title.length > 100) {
      return res.status(400).json({
        error: "Chat title must be between 1 and 100 characters."
      });
    }

    const chat = await Chat.findOneAndUpdate(
      {
        _id: req.params.id,
        userId: req.user.id
      },
      { $set: { title } },
      { new: true, runValidators: true }
    );

    if (!chat) {
      return res.status(404).json({
        error: "Chat not found."
      });
    }

    res.json({
      success: true,
      chat
    });

  } catch (error) {
    console.error("Rename Error:", error.message);
    res.status(500).json({
      error: "Could not rename chat."
    });
  }
});

// DELETE CHAT

app.delete("/api/chats/:id", auth, async (req, res) => {
  try {
    const result = await Chat.deleteOne({
      _id: req.params.id,
      userId: req.user.id
    });

    res.json({
      success: result.deletedCount === 1
    });

  } catch {
    res.status(500).json({
      error: "Could not delete chat."
    });
  }
});

// PDF UPLOAD AND READING

app.post("/api/read-pdf", async (req, res) => {
  try {
    const { pdfBase64, fileName } = req.body;

    if (!pdfBase64 || typeof pdfBase64 !== "string") {
      return res.status(400).json({
        error: "Please upload a PDF file."
      });
    }

    if (pdfBase64.length > 11.5 * 1024 * 1024) {
      return res.status(413).json({
        error: "PDF must be smaller than 8 MB."
      });
    }

    const cleanBase64 = pdfBase64.replace(
      /^data:application\/pdf;base64,/,
      ""
    );

    const buffer = Buffer.from(cleanBase64, "base64");

    if (
      buffer.length === 0 ||
      buffer.length > 8 * 1024 * 1024 ||
      buffer.subarray(0, 5).toString() !== "%PDF-"
    ) {
      return res.status(400).json({
        error: "Invalid PDF file or file is larger than 8 MB."
      });
    }

    const result = await pdfParse(buffer);
    const extractedText = result.text?.trim();

    if (!extractedText) {
      return res.status(400).json({
        error: "This PDF has no readable text. Scanned PDFs need OCR."
      });
    }

    res.json({
      success: true,
      fileName: fileName || "document.pdf",
      pages: result.numpages,
      text: extractedText.slice(0, 50000)
    });

  } catch (error) {
    console.error("PDF Error:", error.message);

    res.status(500).json({
      error: "Could not read this PDF."
    });
  }
});

// AI CHAT

app.post("/api/chat", async (req, res) => {
  try {
    const { message, history = [] } = req.body;

    if (!message || typeof message !== "string") {
      return res.status(400).json({
        error: "Message required."
      });
    }

    const messages = [
      {
        role: "system",
        content: "You are NEXORA AI, a helpful and intelligent AI assistant. Answer clearly and accurately."
      },
      ...history.slice(-20).filter(m =>
        ["user", "assistant"].includes(m.role) &&
        typeof m.content === "string"
      ),
      {
        role: "user",
        content: message
      }
    ];

    const response = await client.chat.completions.create({
      model: "openai/gpt-oss-20b",
      messages
    });

    res.json({
      reply: response.choices[0].message.content
    });

  } catch (error) {
    console.error("Chat Error:", error.message);

    res.status(500).json({
      error: "Chat failed."
    });
  }
});

// AI PHOTO UNDERSTANDING

app.post("/api/vision", async (req, res) => {
  try {
    const { message, image } = req.body;

    if (!image || typeof image !== "string") {
      return res.status(400).json({
        error: "Please upload an image."
      });
    }

    if (!/^data:image\/(jpeg|png|webp);base64,/i.test(image)) {
      return res.status(400).json({
        error: "Only JPG, PNG and WEBP images are supported."
      });
    }

    if (image.length > 7 * 1024 * 1024) {
      return res.status(413).json({
        error: "Image is too large. Maximum 5 MB."
      });
    }

    const response = await client.chat.completions.create({
      model: "meta-llama/llama-4-scout-17b-16e-instruct",
      messages: [
        {
          role: "system",
          content: "You are NEXORA AI. Understand the image and answer the user's question clearly. Reply in Hindi when the user writes in Hindi."
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: typeof message === "string" && message.trim()
                ? message
                : "Describe this image."
            },
            {
              type: "image_url",
              image_url: {
                url: image
              }
            }
          ]
        }
      ]
    });

    res.json({
      success: true,
      reply: response.choices[0].message.content
    });

  } catch (error) {
    console.error("Vision Error:", error.message);

    res.status(500).json({
      error: "Photo understanding failed. Please try again."
    });
  }
});

// AI IMAGE GENERATION

app.post("/api/generate-image", async (req, res) => {
  try {
    const { prompt } = req.body;

    if (!prompt || typeof prompt !== "string") {
      return res.status(400).json({
        error: "Image prompt required."
      });
    }

    const url =
      `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-1-schnell`;

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        prompt,
        steps: 4
      })
    });

    const data = await response.json();

    if (!response.ok || !data.success || !data.result?.image) {
      throw new Error("Image generation failed.");
    }

    res.json({
      success: true,
      imageUrl: "data:image/jpeg;base64," + data.result.image
    });

  } catch (error) {
    console.error("Image Error:", error.message);

    res.status(500).json({
      error: "Image generation failed."
    });
  }
});

// CONNECT DATABASE AND START SERVER

async function startServer() {
  try {
    if (
      !process.env.MONGODB_URI ||
      !JWT_SECRET ||
      !process.env.GROQ_API_KEY
    ) {
      throw new Error("MONGODB_URI, JWT_SECRET or GROQ_API_KEY is missing.");
    }

    await mongoose.connect(process.env.MONGODB_URI);

    console.log("MongoDB Connected Successfully!");

    app.listen(PORT, () => {
      console.log(`NEXORA AI running on port ${PORT}`);
    });

  } catch (error) {
    console.error("Server Startup Error:", error.message);
    process.exit(1);
  }
}

startServer();
