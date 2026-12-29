
const express = require("express");
const cors = require("cors");
const OpenAI = require("openai");

const app = express();

app.use(cors());
app.use(express.json({ limit: "12mb" }));

const client = new OpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: "https://api.groq.com/openai/v1"
});

app.get("/", (req, res) => {
  res.send("NEXORA AI Backend is running!");
});

// AI CHAT
app.post("/api/chat", async (req, res) => {
  try {
    const { message } = req.body;

    if (!message) {
      return res.status(400).json({ error: "Message required." });
    }

    const response = await client.chat.completions.create({
      model: "openai/gpt-oss-20b",
      messages: [{ role: "user", content: message }]
    });

    res.json({
      reply: response.choices[0].message.content
    });
  } catch (error) {
    console.error("Chat Error:", error.message);
    res.status(500).json({ error: "Chat failed." });
  }
});

// CLOUDFLARE AI IMAGE GENERATION
app.post("/api/generate-image", async (req, res) => {
  try {
    const { prompt } = req.body;

    if (!prompt || typeof prompt !== "string") {
      return res.status(400).json({ error: "Image prompt required." });
    }

    if (!process.env.CLOUDFLARE_API_TOKEN ||
        !process.env.CLOUDFLARE_ACCOUNT_ID) {
      return res.status(500).json({
        error: "Cloudflare credentials missing."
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
        prompt: prompt,
        steps: 4
      })
    });

    const data = await response.json();

    if (!response.ok || !data.success || !data.result?.image) {
      console.error("Cloudflare Error:", data);
      throw new Error("Cloudflare image generation failed.");
    }

    res.json({
      success: true,
      imageUrl: "data:image/jpeg;base64," + data.result.image
    });

  } catch (error) {
    console.error("Image Error:", error.message);
    res.status(500).json({
      error: "Image generation failed. Please try again."
    });
  }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`NEXORA AI running on port ${PORT}`);
});
