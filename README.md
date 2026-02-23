# LinkedIn Outreach Extension

A Chrome Sidebar Extension for automating LinkedIn lead generation.

## Features

- **Scrape**: Extract names and profile URLs from LinkedIn search results.
- **Connect**: Automate connection requests from scraped data or CSV upload.
- **Message**: Automate messaging to accepted connections.
- **Persistence**: Store all data in a local MongoDB database.

## Setup Instructions

### 1. Backend Setup

1. Open a terminal in the `backend` folder.
2. Ensure you have MongoDB installed and running on `localhost:27017`.
3. Run `npm start` (or `node index.js`).
   - The server will run on `http://localhost:5000`.

### 2. Extension Setup

1. Open Chrome and go to `chrome://extensions/`.
2. Enable **Developer mode** (toggle in the top right).
3. Click **Load unpacked** and select the `extension` folder in this project.
4. Click the extension icon to open the Sidebar.

## How to Use

1. **Scraping**: Navigate to a LinkedIn search page (e.g., search for "Lawyers"), then click **Scrape Profiles** in the extension.
2. **Connecting**: Go to the **Connect** tab. You can fetch profiles from the DB or upload a CSV file with `Name, URL` format. Click **Start Connecting**.
3. **Messaging**: Go to the **Message** tab. Input your message template. Click **Send Messages**.

## Important Notes

- This tool is for educational purposes. Use responsibly according to LinkedIn's Terms of Service.
- Ensure the Backend is running while using the extension.
