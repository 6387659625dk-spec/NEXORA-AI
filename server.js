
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

    if (!message || typeof message !== "string") {
      return res.status(400).json({
        error: "Please enter a message."
      });
    }

    const response = await client.chat.completions.create({
      model: "openai/gpt-oss-20b",
      messages: [
        { role: "user", content: message }
      ]
    });

    res.json({
      reply: response.choices[0].message.content
    });

  } catch (error) {
    console.error("Chat Error:", error.message);
    res.status(500).json({
      error: "NEXORA AI could not respond."
    });
  }
});

// AI PHOTO EDITING
app.post("/api/edit-image", async (req, res) => {
  try {
    const { imageData, prompt } = req.body;

    if (!process.env.FAL_KEY) {
      return res.status(500).json({
        error: "FAL_KEY is missing in Render."
      });
    }

    if (!imageData || !prompt) {
      return res.status(400).json({
        error: "Photo and editing instruction are required."
      });
    }

    const match = imageData.match(
      /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/i
    );

    if (!match) {
      return res.status(400).json({
        error: "Please upload a PNG, JPG or WEBP photo."
      });
    }

    const imageBuffer = Buffer.from(match[2], "base64");

    if (imageBuffer.length > 8 * 1024 * 1024) {
      return res.status(400).json({
        error: "Photo must be smaller than 8 MB."
      });
    }

    const { fal } = await import("@fal-ai/client");

    fal.config({
      credentials: process.env.FAL_KEY
    });

    const file = new File(
      [imageBuffer],
      "nexora-photo." + (match[1].split("/")[1] === "jpeg" ? "jpg" : match[1].split("/")[1]),
      { type: match[1] }
    );

    const imageUrl = await fal.storage.upload(file);

    const result = await fal.subscribe(
      "fal-ai/qwen-image-edit/image-to-image",
      {
        input: {
          prompt: prompt,
          image_url: imageUrl,
          num_images: 1,
          output_format: "png"
        }
      }
    );

    if (!result.data.images || !result.data.images.length) {
      throw new Error("No edited image returned.");
    }

    res.json({
      success: true,
      imageUrl: result.data.images[0].url,
      message: "Photo edited successfully!"
    });

  } catch (error) {
    console.error("Photo Edit Error:", error.message);

    res.status(500).json({
      error: "Photo editing failed. Please try again."
    });
  }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`NEXORA AI running on port ${PORT}`);
});
