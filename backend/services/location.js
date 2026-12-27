const COORDINATE_DECIMALS = 2;

function normalizeCoordinates(latitude, longitude) {
    if (latitude === undefined && longitude === undefined) {
        return null;
    }

    if (typeof latitude !== "number" ||
        typeof longitude !== "number" ||
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180) {
        throw new Error("Please provide a valid approximate map location.");
    }

    return {
        latitude: Number(latitude.toFixed(COORDINATE_DECIMALS)),
        longitude: Number(longitude.toFixed(COORDINATE_DECIMALS))
    };
}

module.exports = { COORDINATE_DECIMALS, normalizeCoordinates };
