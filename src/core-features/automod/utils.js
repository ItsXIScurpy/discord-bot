'use strict';

const config = require('../../../config.json');

const settings = config['core-features']?.automod ?? {};

const list = (value) => (Array.isArray(value) ? value.map(String).map((v) => v.trim()).filter(Boolean) : []);

const isOn = (section) => section?.enabled === true;

module.exports = { settings, list, isOn };
