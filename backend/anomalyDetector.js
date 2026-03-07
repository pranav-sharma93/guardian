function detectAnomaly(data) {

  if (data.pedestrians > 80) {
    return "Crowd Surge Alert";
  }

  if (data.pedestrians < 5) {
    return "Low Pedestrian Activity";
  }

  return "Normal";
}

module.exports = detectAnomaly;