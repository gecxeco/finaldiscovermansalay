// map-service/routes/touristSpots.js
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { getPool } = require('../../config/db'); // adjust if your path differs

const router = express.Router();

// Determine uploads directory robustly (try a few common locations)
const candidateBaseFolders = [
  path.join(__dirname, '..', '..', 'uploads'), // repo root /uploads
  path.join(__dirname, '..', 'uploads'),       // map-service/uploads
  path.join(process.cwd(), 'uploads'),         // CWD/uploads
];

let baseUploads = candidateBaseFolders.find(p => {
  try { return fs.existsSync(p) && fs.statSync(p).isDirectory(); }
  catch (e) { return false; }
});

// If none found, create the first candidate (repo-root relative)
if (!baseUploads) {
  baseUploads = path.join(__dirname, '..', '..', 'uploads');
  try {
    fs.mkdirSync(baseUploads, { recursive: true });
    console.info(`Created uploads root at ${baseUploads}`);
  } catch (err) {
    console.warn(`Could not create uploads root at ${baseUploads}:`, err.message);
  }
}

const uploadDir = path.join(baseUploads, 'touristspotsmap');

// ensure the specific folder exists
if (!fs.existsSync(uploadDir)) {
  try {
    fs.mkdirSync(uploadDir, { recursive: true });
    console.info(`Created touristspotsmap folder at ${uploadDir}`);
  } catch (err) {
    console.error(`Failed to create upload directory ${uploadDir}:`, err.message);
  }
}

// multer storage configuration
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    // ensure destination exists (defensive)
    try {
      if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
      cb(null, uploadDir);
    } catch (err) {
      cb(err);
    }
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '';
    const safeBase = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, safeBase + ext);
  },
});
const upload = multer({ storage });

// ----- Routes -----

// GET all tourist spots
router.get('/', async (req, res) => {
  try {
    const pool = await getPool();
    const [rows] = await pool.query('SELECT * FROM tourist_spots ORDER BY id DESC');
    // Convert filenames to public URLs if needed (frontend expects API_BASE + /uploads/top_destinations/...)
    const host = process.env.MAP_SERVICE_BASE_URL || `${req.protocol}://${req.get('host')}`;
    const mapped = rows.map(r => ({
      ...r,
      image_url: r.image ? `${host}/uploads/touristspotsmap/${r.image}` : null,
    }));
    res.json(mapped);
  } catch (err) {
    console.error('Error fetching tourist spots:', err);
    res.status(500).json({ error: 'Error fetching tourist spots' });
  }
});

// ADD a new tourist spot
router.post('/', upload.single('image'), async (req, res) => {
  try {
    const { name, lat, lng, category } = req.body;
    const image = req.file?.filename;

    if (!name || !lat || !lng || !image || !category) {
      // if multer failed to provide file, also remove any partial file entry
      return res.status(400).json({ error: 'All fields (name, lat, lng, image, category) are required.' });
    }

    const pool = await getPool();
    await pool.query(
      'INSERT INTO tourist_spots (name, lat, lng, category, image) VALUES (?, ?, ?, ?, ?)',
      [name, parseFloat(lat), parseFloat(lng), category, image]
    );

    res.status(201).json({ message: 'Tourist spot added successfully.', image });
  } catch (err) {
    console.error('Error adding spot:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// UPDATE an existing tourist spot
router.put('/:id', upload.single('image'), async (req, res) => {
  try {
    const { id } = req.params;
    const { name, lat, lng, category } = req.body;
    const image = req.file?.filename;

    const pool = await getPool();
    const [rows] = await pool.query('SELECT image FROM tourist_spots WHERE id = ?', [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Tourist spot not found.' });

    const oldImage = rows[0].image;
    if (image && oldImage) {
      const oldPath = path.join(uploadDir, oldImage);
      try {
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      } catch (err) {
        console.warn(`Failed to delete old image ${oldPath}:`, err.message);
      }
    }

    await pool.query(
      `UPDATE tourist_spots
       SET name = ?, lat = ?, lng = ?, category = ?, image = COALESCE(?, image)
       WHERE id = ?`,
      [name, parseFloat(lat), parseFloat(lng), category, image, id]
    );

    res.json({ message: 'Tourist spot updated successfully.', image });
  } catch (err) {
    console.error('Error updating spot:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// DELETE a tourist spot
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const pool = await getPool();

    const [rows] = await pool.query('SELECT image FROM tourist_spots WHERE id = ?', [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Not found' });

    const filename = rows[0].image;
    if (filename) {
      const filePath = path.join(uploadDir, filename);
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch (err) {
        console.warn(`Failed to delete file ${filePath}:`, err.message);
      }
    }

    await pool.query('DELETE FROM tourist_spots WHERE id = ?', [id]);
    res.json({ message: 'Tourist spot deleted.' });
  } catch (err) {
    console.error('Error deleting tourist spot:', err);
    res.status(500).json({ error: 'Error deleting tourist spot' });
  }
});

module.exports = router;
