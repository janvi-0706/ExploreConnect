require("dotenv").config();

const fs = require("fs");
const path = require("path");
const { google } = require("googleapis");

const OAuth2 = google.auth.OAuth2;

const requiredEnv = [
  "CLIENT_ID",
  "CLIENT_SECRET",
  "REDIRECT_URI",
  "REFRESH_TOKEN",
  "EMAIL",
];

const missingEnv = requiredEnv.filter((key) => !process.env[key]);
if (missingEnv.length) {
  console.error("Missing required env vars:", missingEnv.join(", "));
  process.exit(1);
}

const oauth2Client = new OAuth2(
  process.env.CLIENT_ID,
  process.env.CLIENT_SECRET,
  process.env.REDIRECT_URI
);

oauth2Client.setCredentials({
  refresh_token: process.env.REFRESH_TOKEN,
});

const gmail = google.gmail({
  version: "v1",
  auth: oauth2Client,
});

async function sendEmail() {

  // PPT/PDF file path
  const filePath = path.join(__dirname, "presentation.pptx");

  // Read file
  const attachment = fs.readFileSync(filePath).toString("base64");

  const boundary = "boundary123";

  const messageParts = [
    `From: ${process.env.EMAIL}`,
    `To: ${process.env.EMAIL}`,
    "Subject: Singing Bowl Presentation",
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary=${boundary}`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "",
    "Hello,\n\nPlease find attached presentation.",
    "",
    `--${boundary}`,
    "Content-Type: application/vnd.openxmlformats-officedocument.presentationml.presentation",
    'Content-Disposition: attachment; filename="presentation.pptx"',
    "Content-Transfer-Encoding: base64",
    "",
    attachment,
    "",
    `--${boundary}--`,
  ];

  const message = messageParts.join("\n");

  const encodedMessage = Buffer.from(message)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  try {

    const response = await gmail.users.messages.send({
      userId: "me",

      requestBody: {
        raw: encodedMessage,
      },
    });

    console.log("Email Sent Successfully");
    console.log(response.data);

  } catch (error) {

    console.error("Error Sending Email");
    console.error(error.response?.data || error.message || error);
  }
}

sendEmail();