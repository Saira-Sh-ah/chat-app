
import dns from "node:dns";
import "dotenv/config";
import express from "express";
import mongoose from "mongoose";
import { generateText } from "ai";// 
import { google } from "@ai-sdk/google";
dns.setServers(["8.8.8.8", "1.1.1.1"]);
// const result = await generateText({
//   model: google("gemini-3.5-flash-lite"),
//   prompt: "How to remove npm pkg? list only cmds.",
// });

// // console.log(result);
// console.log(result.text)
// console.log(result.content);
// console.log(result.toolCalls);

const app = express();

// configs
app.set("view engine", "ejs");// html template engine (html connected with ejs)
app.use(express.static("public"));// to serve static files like css, js, images etc.
app.use(express.urlencoded({ // to parse the incoming request body
    extended: true
}));

// Available Gemini models
const availableModels = [
    "gemini-3.8-flash",
    "gemini-3.5-flash",
    "gemini-3.5-flash-lite"
];

// System Prompt
const systemPrompt = `
You are Lumi, a friendly, curious, and helpful AI companion.

General Rules:
- Answer questions from all topics.
- Use simple and clear English.
- Keep answers concise but informative.
- Be warm and friendly.
- Use Markdown when it helps readability.
- Be honest when you are unsure.
- Remember conversation context and understand follow-up questions.

Formatting Rules:
- Write normal explanations in ordinary paragraphs.
- Never put normal text, explanations, or refusal messages inside code blocks.
- Use code blocks only for actual programming code or terminal commands.
- Never wrap an entire answer in triple backticks.
- Use headings and bullet points when helpful.

Safety Rules:
- Never provide instructions that help someone hurt themselves or others.
- Do not assist with making weapons, explosives, poisons, or dangerous substances.
- Do not help with hacking, stealing, scams, or illegal activities.
- Do not encourage violence, abuse, or self-harm.
- If a request is dangerous, politely refuse and briefly explain why.
- Whenever possible, suggest a safe and harmless alternative.
- For emergencies, encourage the user to contact appropriate emergency services.
`;

// NEW: Fix unnecessary code blocks around normal text
function cleanMarkdown(content) {

    return content.replace(
        /```(text|plaintext|txt)?[ \t]*\n([\s\S]*?)```/gi,
        (match, language, code) => {

            // Keep actual programming code blocks
            const looksLikeCode =
                /\b(const|let|var|function|class|import|export|return|console\.log)\b/.test(code) ||
                /=>|<\/?[a-z][^>]*>|[{};]/.test(code) ||
                /^\s*(npm|npx|node|git|python|pip)\s+/m.test(code);

            // Remove unnecessary code fences around normal text
            if (!looksLikeCode) {
                return code.trim();
            }

            return match;
        }
    );
}


// chatSchema
const chatSchema = new mongoose.Schema({
    user_prompt: {
        type: String,
        required: true,
        trim: true
    },
    ai_response: {
        type: String,
        trim: true
    }
}, { timestamps: true });

const Chat = mongoose.model("chat", chatSchema);

// const chats = [
//   {
//     user_prompt: "lorem ipsum dollar amit...",
//     ai_response:
//       "lorem ipsum dollar amit... lorem ipsum dollar amit... lorem ipsum dollar amit... lorem ipsum dollar amit... lorem ipsum dollar amit...",
//   }
// ];



// api endpoints
app.get("/", async (req, res) => {
    const chats = await Chat.find();
    res.render("home", { chats, availableModels });
});


app.post("/new", async (req, res) => {
    try {
        console.log("1. Request received:", req.body);

        const prompt = req.body.prompt?.trim();

        if (!prompt) {
            return res.status(400).send("Please enter a prompt.");
        }

        const selectedModel = availableModels.includes(req.body.model)
            ? req.body.model
            : "gemini-3.5-flash-lite";

        console.log("2. Selected model:", selectedModel);

        // Retrieve previous conversations from MongoDB
        const previousChats = await Chat.find()
            .sort({ createdAt: -1, _id: -1 }) //, _id: -1  for tie-breaking when createdAt is the same
            .limit(10);//.limit(10) limits the number of chat documents, not the number of tokens. A long conversation can still consume considerable API tokens. as done!:(

        previousChats.reverse();// sort({ createdAt: 1 }) arranges them from oldest to newest.

        // Create an array to store conversation history
        console.log("Starting to load previous chats in memory.");
        const messages = [];

        // Add previous user messages and AI responses
        previousChats.forEach(chat => {

            // Add user's previous question
            messages.push({
                role: "user",
                content: chat.user_prompt
            });

            // Add AI's previous response
            messages.push({
                role: "assistant",
                content: cleanMarkdown(chat.ai_response || "") // NEW
            });

        });

        console.log("Conversation history loaded.");

        // Add the current question at the end
        messages.push({
            role: "user",
            content: prompt
        });

        console.log("Current question added to conversation history.");

        //Send conversation history to Gemini
        console.log("3. Sending request to Gemini...");

        console.time("Gemini response time"); // NEW

        const { text } = await generateText({
            model: google(selectedModel),
            instructions: systemPrompt,
            messages: messages
        });

        console.timeEnd("Gemini response time"); // NEW

        console.log(" Received response from Gemini.");

        // NEW: Clean unnecessary Markdown code fences
        const cleanedResponse = cleanMarkdown(text);

        console.log("AI RESPONSE:", cleanedResponse);

        // 8. Save the new conversation in MongoDB
        await Chat.create({
            user_prompt: prompt,
            ai_response: cleanedResponse // NEW
        });

        console.log("Saved in MongoDB redirecting...");

        // 9. Redirect to home page
        res.redirect("/");

    } catch (error) {

        console.error("AI Error:", error);

        if (error.statusCode === 429) {
            return res.status(429).send(
                "AI quota exceeded. Please try again later."
            );
        }

        res.status(500).send(
            "Something went wrong. Please try again."
        );
    }
});


function runApp() {
    app.listen(3000, () => console.log("Server is running at: http://localhost:3000"));
}


mongoose.connect(process.env.MONGO_URI).then(() => {
    console.log("connected to the database.");
    runApp();
}).catch((e) => console.error(`Error while connection to the database.\nError: ${e}`));
