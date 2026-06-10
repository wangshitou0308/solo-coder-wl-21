const mongoose = require('mongoose');
const config = require('../config');

let db;

async function connect() {
  if (db) return db;
  
  try {
    await mongoose.connect(config.mongo.uri, config.mongo.options);
    db = mongoose.connection;
    console.log(`Connected to MongoDB: ${config.mongo.uri}`);
    
    db.on('error', (err) => {
      console.error('MongoDB connection error:', err);
    });
    
    db.on('disconnected', () => {
      console.warn('MongoDB disconnected');
    });
    
    return db;
  } catch (error) {
    console.error('Failed to connect to MongoDB:', error);
    throw error;
  }
}

async function disconnect() {
  if (db) {
    await mongoose.disconnect();
    db = null;
    console.log('Disconnected from MongoDB');
  }
}

module.exports = { connect, disconnect, mongoose };
