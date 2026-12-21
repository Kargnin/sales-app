export const mockFiles = new Map<string, string>();
export const orderFiles = {
  Paths: { document: "document", cache: "cache" },
  Directory: class {
    path: string;
    constructor(parent: string | { path: string }, child: string) {
      this.path =
        (typeof parent === "string" ? parent : parent.path) + "/" + child;
    }
    get exists() {
      return [...mockFiles.keys()].some((key) =>
        key.startsWith(this.path + "/"),
      );
    }
    create() {}
    delete() {
      for (const key of mockFiles.keys())
        if (key.startsWith(this.path + "/")) mockFiles.delete(key);
    }
  },
  File: class {
    path: string;
    constructor(parent: { path: string }, name: string) {
      this.path = parent.path + "/" + name;
    }
    get exists() {
      return mockFiles.has(this.path);
    }
    textSync() {
      return mockFiles.get(this.path);
    }
    write(value: string) {
      mockFiles.set(this.path, value);
    }
    delete() {
      mockFiles.delete(this.path);
    }
  },
};
