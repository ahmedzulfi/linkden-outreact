const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
require('dotenv').config();

const Profile = require('./models/Profile');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// MongoDB Connection
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/linkedin_outreach';
mongoose.connect(MONGODB_URI)
  .then(() => console.log('MongoDB Connected'))
  .catch(err => console.error('MongoDB Connection Error:', err));

// Routes
// 1. Bulk Save Profiles (Scraped)
app.post('/api/profiles/bulk', async (req, res) => {
  try {
    const { profiles } = req.body;
    const results = await Promise.all(profiles.map(async (p) => {
      const updateData = { name: p.name, url: p.url };
      if (p.headline) updateData.headline = p.headline;
      if (p.status) updateData.status = p.status;
      
      return Profile.findOneAndUpdate(
        { url: p.url },
        { ...updateData, updatedAt: Date.now() },
        { upsert: true, new: true }
      );
    }));
    res.json({ message: 'Profiles synced successfully', count: results.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Get All Profiles
app.get('/api/profiles', async (req, res) => {
  try {
    const profiles = await Profile.find().sort({ scrapedAt: -1 });
    res.json(profiles);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Update Profile Status
app.patch('/api/profiles/:id', async (req, res) => {
  try {
    const { status } = req.body;
    const profile = await Profile.findByIdAndUpdate(req.params.id, { status, updatedAt: Date.now() }, { new: true });
    res.json(profile);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
