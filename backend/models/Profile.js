const mongoose = require('mongoose');

const ProfileSchema = new mongoose.Schema({
  name: { type: String, required: true },
  url: { type: String, required: true, unique: true },
  headline: { type: String, default: '' },
  status: { type: String, enum: ['scraped', 'sent', 'pending', 'accepted', 'replied', 'messaged'], default: 'scraped' },
  scrapedAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Profile', ProfileSchema);

