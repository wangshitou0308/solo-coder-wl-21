const { createClient } = require('redis');
const config = require('../config');

let client;
let isConnected = false;

async function connect() {
  if (client && isConnected) return client;
  
  const options = {
    socket: {
      host: config.redis.host,
      port: config.redis.port,
      reconnectStrategy: (retries) => {
        if (retries > 10) {
          return new Error('Redis reconnect failed');
        }
        return Math.min(retries * 50, 500);
      }
    }
  };
  
  if (config.redis.password) {
    options.password = config.redis.password;
  }
  
  client = createClient(options);
  
  client.on('error', (err) => {
    console.error('Redis Client Error:', err);
    isConnected = false;
  });
  
  client.on('connect', () => {
    isConnected = true;
    console.log(`Connected to Redis: ${config.redis.host}:${config.redis.port}`);
  });
  
  client.on('end', () => {
    isConnected = false;
  });
  
  try {
    await client.connect();
    isConnected = true;
    return client;
  } catch (error) {
    console.warn('Redis connection failed, continuing without cache:', error.message);
    isConnected = false;
    return null;
  }
}

async function disconnect() {
  if (client && isConnected) {
    await client.quit();
    client = null;
    isConnected = false;
    console.log('Disconnected from Redis');
  }
}

async function get(key) {
  if (!client || !isConnected) return null;
  try {
    const value = await client.get(key);
    return value ? JSON.parse(value) : null;
  } catch (error) {
    console.warn(`Redis GET error for key ${key}:`, error.message);
    return null;
  }
}

async function set(key, value, ttlSeconds = 3600) {
  if (!client || !isConnected) return false;
  try {
    const serialized = JSON.stringify(value);
    if (ttlSeconds > 0) {
      await client.setEx(key, ttlSeconds, serialized);
    } else {
      await client.set(key, serialized);
    }
    return true;
  } catch (error) {
    console.warn(`Redis SET error for key ${key}:`, error.message);
    return false;
  }
}

async function del(key) {
  if (!client || !isConnected) return false;
  try {
    await client.del(key);
    return true;
  } catch (error) {
    console.warn(`Redis DEL error for key ${key}:`, error.message);
    return false;
  }
}

async function getKeys(pattern) {
  if (!client || !isConnected) return [];
  try {
    return await client.keys(pattern);
  } catch (error) {
    console.warn(`Redis KEYS error for pattern ${pattern}:`, error.message);
    return [];
  }
}

module.exports = { connect, disconnect, get, set, del, getKeys, getClient: () => client, isConnected: () => isConnected };
