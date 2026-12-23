import { cronJobs } from "convex/server"
import { internal } from "./_generated/api"

const crons = cronJobs()
crons.daily("sync card catalogue", { hourUTC: 5, minuteUTC: 0 }, internal.catalog.sync)
crons.interval("Refresh TopDeck tournaments", { hours: 1 }, internal.tournaments.imports.tick)
crons.interval("Import Riot decklists", { hours: 6 }, internal.tournaments.imports.riotSync)
export default crons
