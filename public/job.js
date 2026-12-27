// The name of a job's key, as Studio measures it and the API stores it: without spaces around it and with each accent
// in its letter. The API decides, and Studio says earlier what is too long.
export const longestJobName = 80
export const jobName = text => text.trim().normalize()
